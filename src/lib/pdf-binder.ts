import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { resolveExportSize, type ResolvedExportSize } from './export-size';

/**
 * The PDF uses the selected physical page size. Its raster page is derived
 * from the same selection, so the image and PDF page dimensions stay aligned
 * without silently cropping or stretching the framed page.
 */
export const PDF_PAGE_PROFILE = 'canva_7x9_frame_pdf';

type PdfImage = {
  width: number;
  height: number;
  data: Buffer;
};

function pdfObject(number: number, body: string | Buffer) {
  const prefix = Buffer.from(`${number} 0 obj\n`, 'ascii');
  const content = typeof body === 'string' ? Buffer.from(body, 'ascii') : body;
  return Buffer.concat([prefix, content, Buffer.from('\nendobj\n', 'ascii')]);
}

function pdfNumber(value: number) {
  return value.toFixed(4).replace(/\.?0+$/, '');
}

function fitImageToPage(image: Pick<PdfImage, 'width' | 'height'>, pageSize: ResolvedExportSize) {
  const scale = Math.min(pageSize.widthPoints / image.width, pageSize.heightPoints / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    width,
    height,
    left: (pageSize.widthPoints - width) / 2,
    bottom: (pageSize.heightPoints - height) / 2,
  };
}

async function decodePage(page: Uint8Array, pageNumber: number, pageSize: ResolvedExportSize): Promise<PdfImage> {
  const { data, info } = await sharp(page)
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.width !== pageSize.widthPx || info.height !== pageSize.heightPx) {
    throw new Error(`PDF page ${pageNumber} must be ${pageSize.widthPx}x${pageSize.heightPx} px.`);
  }
  if (info.channels !== 3) {
    throw new Error(`PDF page ${pageNumber} must decode to an RGB raster.`);
  }

  return { width: info.width, height: info.height, data };
}

/**
 * Bind the already-composed PNG pages into one static PDF in export order.
 * The worker remains Node-only: PNGs are decoded to RGB and embedded as
 * lossless Flate-compressed PDF image streams, so no external PDF runtime is
 * required in production.
 */
export async function bindCanvaPagesToPdf(pages: readonly Uint8Array[], pageSize = resolveExportSize()) {
  if (pages.length === 0) throw new Error('At least one page is required to create a PDF.');

  const objects = new Map<number, Buffer>();
  const pageReferences: number[] = [];
  let nextObjectNumber = 3;

  for (let index = 0; index < pages.length; index += 1) {
    const image = await decodePage(pages[index], index + 1, pageSize);
    const imageObjectNumber = nextObjectNumber++;
    const contentObjectNumber = nextObjectNumber++;
    const pageObjectNumber = nextObjectNumber++;
    const compressed = deflateSync(image.data, { level: 6 });
    const imageBody = Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
        'ascii',
      ),
      compressed,
      Buffer.from('\nendstream', 'ascii'),
    ]);
    const imageBox = fitImageToPage(image, pageSize);
    const contentStream = `q\n${pdfNumber(imageBox.width)} 0 0 ${pdfNumber(imageBox.height)} ${pdfNumber(imageBox.left)} ${pdfNumber(imageBox.bottom)} cm\n/Im${index} Do\nQ\n`;
    const content = `<< /Length ${Buffer.byteLength(contentStream, 'ascii')} >>\nstream\n${contentStream}endstream`;
    const pageBody = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfNumber(pageSize.widthPoints)} ${pdfNumber(pageSize.heightPoints)}] /Resources << /XObject << /Im${index} ${imageObjectNumber} 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`;

    objects.set(imageObjectNumber, pdfObject(imageObjectNumber, imageBody));
    objects.set(contentObjectNumber, pdfObject(contentObjectNumber, content));
    objects.set(pageObjectNumber, pdfObject(pageObjectNumber, pageBody));
    pageReferences.push(pageObjectNumber);
  }

  objects.set(1, pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>'));
  objects.set(2, pdfObject(2, `<< /Type /Pages /Kids [${pageReferences.map((number) => `${number} 0 R`).join(' ')}] /Count ${pageReferences.length} >>`));

  const header = Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary');
  const parts: Buffer[] = [header];
  const offsets = new Array<number>(nextObjectNumber).fill(0);
  let outputLength = header.length;
  for (let number = 1; number < nextObjectNumber; number += 1) {
    offsets[number] = outputLength;
    const object = objects.get(number);
    if (!object) throw new Error(`Missing PDF object ${number}.`);
    parts.push(object);
    outputLength += object.length;
  }

  const xrefOffset = outputLength;
  const xref = [
    `xref\n0 ${nextObjectNumber}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    `trailer\n<< /Size ${nextObjectNumber} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ].join('\n');
  parts.push(Buffer.from(xref, 'ascii'));
  return Buffer.concat(parts);
}
