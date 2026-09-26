import type { Box, Mask, Opening } from './types';

type LabelBox = { x: number; y: number; width: number; height: number };
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));

/** Badges occupy exterior space, never the illustration. A separate sheet
 * viewport accommodates them; all artwork coordinates remain unchanged. */
export function endpointMarks(box: Box, exterior: Mask, pitch: number, start: Opening, finish: Opening, startLabel: string, finishLabel: string, startColor = "#127758", finishColor = "#b65323") {
  const occupied: LabelBox[] = [];
  let minX = box.x, minY = box.y, maxX = box.x + box.width, maxY = box.y + box.height;
  const include = (b: LabelBox) => {
    minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width); maxY = Math.max(maxY, b.y + b.height);
  };
  const clear = (b: LabelBox) => {
    if (occupied.some(a => a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y)) return false;
    const x0 = Math.max(0, Math.floor((b.x-box.x)/box.width*exterior.width));
    const y0 = Math.max(0, Math.floor((b.y-box.y)/box.height*exterior.height));
    const x1 = Math.min(exterior.width, Math.ceil((b.x+b.width-box.x)/box.width*exterior.width));
    const y1 = Math.min(exterior.height, Math.ceil((b.y+b.height-box.y)/box.height*exterior.height));
    for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) if (!exterior.data[y*exterior.width+x]) return false;
    return true;
  };
  const markup = ([start, finish] as Opening[]).map((o, index) => {
    const key = index ? 'finish' : 'start';
    const color = index ? finishColor : startColor;
    const label = index ? finishLabel : startLabel;
    const font = Math.max(pitch * .55, Math.max(box.width, box.height) * .019);
    const w = Math.max(label.length * font * 1.05 + font * 1.6, font * 5.8), h = font * 1.8;
    const vx = DX[o.dir], vy = DY[o.dir];
    let distance = pitch * 1.15;
    let badge: LabelBox;
    do {
      const x = o.exitX + vx*distance, y = o.exitY + vy*distance;
      badge = {x: x-(vx===1 ? 0 : vx===-1 ? w : w/2), y: y-(vy===1 ? 0 : vy===-1 ? h : h/2), width:w, height:h};
      distance += pitch*.4;
    } while (!clear({x:badge.x-font*.25,y:badge.y-font*.25,width:w+font*.5,height:h+font*.5}));
    occupied.push(badge); include(badge);
    const near = { x:o.exitX-vx*pitch*.15, y:o.exitY-vy*pitch*.15 };
    const far = { x:o.exitX+vx*pitch*.8, y:o.exitY+vy*pitch*.8 };
    const tail = index ? near : far, tip = index ? far : near;
    const direction = index ? 1 : -1;
    const head = pitch*.23;
    const back = {x:tip.x-vx*direction*head,y:tip.y-vy*direction*head};
    const labelEdge = {x: badge.x+(vx===1 ? 0 : vx===-1 ? w : w/2), y:badge.y+(vy===1 ? 0 : vy===-1 ? h : h/2)};
    include({x:Math.min(near.x,far.x)-head,y:Math.min(near.y,far.y)-head,width:Math.abs(near.x-far.x)+head*2,height:Math.abs(near.y-far.y)+head*2});
    return `<g data-endpoint="${key}" aria-label="${index ? 'Uscita' : 'Ingresso'}: ${esc(label)}">
      <path d="M${labelEdge.x} ${labelEdge.y} L${far.x} ${far.y}" fill="none" stroke="${color}" stroke-width="${pitch*.035}" stroke-dasharray="${pitch*.09} ${pitch*.09}"/>
      <g class="direction-arrow" data-direction="${index ? 'out' : 'in'}" fill="none" stroke="${color}" stroke-width="${pitch*.095}" stroke-linecap="round" stroke-linejoin="round">
        <path d="M${tail.x} ${tail.y} L${tip.x} ${tip.y} M${back.x-vy*head*.6} ${back.y+vx*head*.6} L${tip.x} ${tip.y} L${back.x+vy*head*.6} ${back.y-vx*head*.6}"/>
      </g>
      <g class="endpoint-label">
        <rect x="${badge.x}" y="${badge.y}" width="${w}" height="${h}" rx="${font*.35}" fill="white" stroke="${color}" stroke-width="${pitch*.04}"/>
        <text x="${badge.x+w/2}" y="${badge.y+h/2}" dominant-baseline="central" fill="${color}" font-family="Arial,sans-serif" font-size="${font}" font-weight="700" text-anchor="middle">${esc(label)}</text>
      </g>
    </g>`;
  }).join('');
  const pad = pitch*.35;
  minX-=pad; minY-=pad; maxX+=pad; maxY+=pad;
  // Preserve the original aspect ratio while adding room around the artwork.
  const ratio = box.width/box.height;
  if ((maxX-minX)/(maxY-minY) > ratio) {
    const extra = (maxX-minX)/ratio-(maxY-minY); minY-=extra/2; maxY+=extra/2;
  } else {
    const extra = (maxY-minY)*ratio-(maxX-minX); minX-=extra/2; maxX+=extra/2;
  }
  return { markup, viewBox: `${minX} ${minY} ${maxX-minX} ${maxY-minY}` };
}
