import { DOMParser } from '@xmldom/xmldom';
import { ApiError } from './api';

/** SVGs are stored as private images, never interpolated into application HTML.
 * Validate nested vector resources too, without fetching external resources. */
export function assertSafeMazeSvg(source: string, generated = false, depth = 0): void {
  const invalid = (message: string): never => { throw new ApiError(400, 'INVALID_MAZE_SVG', message); };
  if (depth > 4 || /<!\s*(?:DOCTYPE|ENTITY)/i.test(source)) invalid('The SVG contains unsupported declarations or nested resources.');
  let doc;
  try { doc = new DOMParser({ onError: () => { throw new Error('Invalid XML'); } }).parseFromString(source, 'image/svg+xml'); }
  catch { invalid('The SVG is not valid XML.'); }
  const root = doc!.documentElement;
  if (!root || root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') invalid('A valid SVG document is required.');
  const rootSvg = root!;
  let hasSolution = false;
  const cssSafe = (value: string) => {
    const css = value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\\([0-9a-f]{1,6})\s?/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/\\(.)/g, '$1');
    if (/@import|expression\s*\(/i.test(css)) invalid('External styles are not supported in maze SVGs.');
    for (const match of css.matchAll(/url\(\s*['"]?([^)'"\s]*)/gi)) {
      if (!match[1].startsWith('#') && !/^data:(?:image\/(?:png|jpe?g|gif|webp)|font\/(?:woff2?|ttf|otf)|application\/(?:font-woff|x-font-ttf|vnd.ms-fontobject));base64,/i.test(match[1])) invalid('SVG styles must reference local definitions or embedded images/fonts.');
    }
  };
  const elements = [rootSvg, ...Array.from(rootSvg.getElementsByTagName('*'))];
  if (elements.length > 100_000) invalid('The SVG has too many elements.');
  for (const element of elements) {
    if (/^(script|foreignObject|iframe|object|embed|audio|video|animate.*|set|discard)$/i.test(element.localName || '')) invalid('Active content is not supported in maze SVGs.');
    if (element.getAttribute('id') === 'opening-choices' || element.hasAttribute('data-opening-index')) invalid('Save the generated SVG without preview editing controls.');
    if (element.getAttribute('id') === 'solution') hasSolution = true;
    if (element.localName === 'style') cssSafe(element.textContent || '');
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.localName || attribute.name;
      if (/^on/i.test(name) || (name === 'base' && attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace')) invalid('Active SVG attributes are not supported.');
      if (name === 'href' || name === 'src') {
        const value = attribute.value.trim();
        if (value.startsWith('#')) continue;
        if (!/^data:image\/(?:svg\+xml|png|jpeg|jpg|gif|webp);/i.test(value)) invalid('Use self-contained SVGs without external resources.');
        if (/^data:image\/svg\+xml;/i.test(value)) {
          const comma = value.indexOf(',');
          if (comma < 0) invalid('Invalid embedded SVG resource.');
          let nested: string;
          try { nested = /;base64$/i.test(value.slice(0, comma)) ? Buffer.from(value.slice(comma + 1), 'base64').toString('utf8') : decodeURIComponent(value.slice(comma + 1)); }
          catch { invalid('Invalid embedded SVG encoding.'); }
          assertSafeMazeSvg(nested!, false, depth + 1);
        }
      } else if (/url\s*\(|@import|\\/i.test(attribute.value) || name === 'style') cssSafe(attribute.value);
    }
  }
  if (generated && (rootSvg.getAttribute('data-artwork') !== 'native-svg' || rootSvg.getAttribute('data-unique') !== 'true' || !hasSolution)) invalid('Save a successfully generated maze with its solution.');
}
