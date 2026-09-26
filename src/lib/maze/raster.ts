import { exteriorMask, largestComponent } from "./mask";
import { traceMask } from "./trace";
import type { Artwork, Box, Mask } from "./types";

const NS = "http://www.w3.org/2000/svg";
export type RegionMode = "auto" | "interior" | "silhouette";
export type RasterResult = {
  fill: Mask;
  stroke: Mask;
  viewBox: Box;
  artwork: Artwork;
  outlineTraced: boolean;
  ignoredIslands: number;
};

/** Native vectors are an immutable render asset. Pixels are only analysis data. */
export async function readSvg(svgText: string, corridorsAcross: number, mode: RegionMode = "auto"): Promise<RasterResult> {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  if (doc.querySelector("parsererror") || svg.localName !== "svg" || svg.namespaceURI !== NS) {
    throw new Error("Questo file non è un SVG leggibile.");
  }
  sanitize(svg);
  const root = svg as unknown as SVGSVGElement;
  const viewBox = readBox(root);
  const serialize = () => new XMLSerializer().serializeToString(root);
  // Keep the actual document (including styles, definitions and group inheritance).
  // An SVG image is still vector content; its document isolation prevents source
  // selectors/IDs from affecting the generated maze, and vice versa.
  const source = serialize();
  const width = root.getAttribute("width") || String(viewBox.width);
  const height = root.getAttribute("height") || String(viewBox.height);
  const aspect = root.getAttribute("preserveAspectRatio") || "xMidYMid meet";
  // Analysis and composition use user-space coordinates. The outer exported SVG
  // owns the original viewport dimensions/aspect mapping, applied exactly once.
  root.setAttribute("width", String(viewBox.width));
  root.setAttribute("height", String(viewBox.height));
  const resource = serialize();
  const longest = Math.max(1024, corridorsAcross * 40);
  const scale = Math.min(2048, longest) / Math.max(viewBox.width, viewBox.height);
  const size = { width: Math.max(16, Math.round(viewBox.width * scale)), height: Math.max(16, Math.round(viewBox.height * scale)) };
  const ink = await rasterize(resource, size.width, size.height);
  const enclosed = largestComponent(floodInterior(ink.data, ink.width, ink.height), ink.width, ink.height);
  const painted = largestComponent(ink.data, ink.width, ink.height);
  const useInterior = mode === "interior" || (mode === "auto" && (enclosed.components[0]?.size ?? 0) > (painted.components[0]?.size ?? 0));
  const chosen = useInterior ? enclosed : painted;
  if (!chosen.components.length) throw new Error("Non trovo una regione chiusa percorribile. Scegli area interna o sagoma piena.");
  const fill = { ...size, data: chosen.data };
  const d = traceMask(fill.data, fill.width, fill.height, viewBox);
  const exterior = exteriorMask(ink.data, ink.width, ink.height);
  return {
    fill,
    stroke: { ...size, data: new Uint8Array(fill.data.length) },
    viewBox,
    artwork: {
      // This raster-derived path is NEVER painted as the source border.
      fills: `<path fill-rule="evenodd" clip-rule="evenodd" d="${d}"/>`,
      barriers: "", contours: "",
      native: { source, resource, width, height, aspect, viewBox: root.getAttribute("viewBox")!, mode: useInterior ? "interior" : "silhouette", exterior: { ...size, data: exterior } },
    },
    outlineTraced: false,
    ignoredIslands: 0,
  };
}

function readBox(svg: SVGSVGElement): Box {
  const numbers = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (numbers.length === 4 && numbers.every(Number.isFinite) && numbers[2] > 0 && numbers[3] > 0) {
    return { x: numbers[0], y: numbers[1], width: numbers[2], height: numbers[3] };
  }
  // SVG without viewBox uses its viewport as user space, not a cropped getBBox.
  const width = svg.width.baseVal.value;
  const height = svg.height.baseVal.value;
  if (!(width > 0 && height > 0)) throw new Error("L’SVG deve avere un viewBox o dimensioni definite.");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  return { x: 0, y: 0, width, height };
}

function sanitize(svg: Element, depth = 0): void {
  svg.querySelectorAll("script,foreignObject,iframe,embed,object,audio,video,animate,animateMotion,animateTransform,set,discard").forEach(node => node.remove());
  const cleanCss = (value: string) => value
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\\(.)/g, '$1')
    .replace(/@import[^;]*(?:;|$)/gi, '')
    .replace(/url\(\s*(['"]?)([^)'"\s]*)\1\s*\)/gi, (original, _quote: string, target: string) => target.startsWith('#') || /^data:(?:image\/(?:png|jpe?g|gif|webp)|font\/(?:woff2?|ttf|otf)|application\/(?:font-woff|x-font-ttf|vnd.ms-fontobject));base64,/i.test(target) ? original : 'none');
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    if (el.localName === 'style' && /@import|url\(|\\/i.test(el.textContent || '')) el.textContent = cleanCss(el.textContent || '');
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      if (attr.name === 'xml:base') el.removeAttribute(attr.name);
      if (attr.name === 'style' || /url\(|@import|\\/i.test(attr.value)) el.setAttribute(attr.name, cleanCss(attr.value));
      if (/^(href|xlink:href)$/i.test(attr.name) && !/^(#|data:image\/)/i.test(attr.value.trim())) el.removeAttribute(attr.name);
      if (/^(href|xlink:href)$/i.test(attr.name) && /^data:image\/svg\+xml;/i.test(attr.value.trim())) {
        try {
          if (depth >= 4) throw new Error('Too many nested SVG resources');
          const value = attr.value.trim(), comma = value.indexOf(',');
          const source = /;base64$/i.test(value.slice(0, comma))
            ? new TextDecoder().decode(Uint8Array.from(atob(value.slice(comma + 1)), c => c.charCodeAt(0)))
            : decodeURIComponent(value.slice(comma + 1));
          const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
          if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') throw new Error('Invalid nested SVG');
          sanitize(doc.documentElement, depth + 1);
          el.setAttribute(attr.name, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(doc.documentElement)));
        } catch { el.removeAttribute(attr.name); }
      }
    }
  }
}

async function rasterize(svg: string, width: number, height: number): Promise<Mask> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Impossibile disegnare questo SVG."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const data = new Uint8Array(width * height);
    for (let i = 0; i < data.length; i++) {
      const p = i * 4;
      // Painted, non-paper pixels are obstacles. No component/element area filter.
      if (Math.min(pixels[p], pixels[p + 1], pixels[p + 2]) < 245) data[i] = 1;
    }
    return { data, width, height };
  } finally { URL.revokeObjectURL(url); }
}

export function fillFraction(mask: Mask): number {
  let minX = mask.width;
  let minY = mask.height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count === 0 || maxX < minX) return 0;
  return count / ((maxX - minX + 1) * (maxY - minY + 1));
}

export function dilate(mask: Mask, width: number, height: number): Mask {
  const out = mask.data.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask.data[y * width + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          out[ny * width + nx] = 1;
        }
      }
    }
  }
  return { data: out, width, height };
}

export function floodInterior(blocked: Uint8Array, width: number, height: number): Uint8Array {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const push = (index: number) => {
    if (index < 0 || index >= seen.length || seen[index] || blocked[index]) return;
    seen[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0) push(index - 1);
    if (x + 1 < width) push(index + 1);
    if (y > 0) push(index - width);
    if (y + 1 < height) push(index + width);
  }
  const inside = new Uint8Array(width * height);
  for (let i = 0; i < inside.length; i++) {
    if (!seen[i] && !blocked[i]) inside[i] = 1;
  }
  return inside;
}
