import { randomUUID } from 'node:crypto';
import { ApiError, activeBook, transaction, jsonValue, type Database } from './api';
import { zipSync } from 'fflate';
import { prisma } from './prisma';
import { KDP_HEIGHT, KDP_WIDTH } from './config';
import { CANVA_PAGE_PROFILE, composeCanvaPage } from './composition';
import { bindCanvaPagesToPdf, PDF_PAGE_PROFILE } from './pdf-binder';
import { EXPORT_PAGE_DPI, resolveExportSize, type ResolvedExportSize } from './export-size';
import { exportStoragePath, joinStorageKey, readStorageFile, removeStorageObject, safeDownloadName, writeStorageFile } from './storage';

type ManifestEntry = {
  position: number;
  subject: string;
  slug: string;
  candidateId: string;
  batchId: string;
  batchName: string;
  fileName: string;
  svgPath: string;
  pageFileName: string;
  pagePath: string;
  format: 'svg';
  pageFormat: 'png';
  pageProfile: string;
  pageWidth: number;
  pageHeight: number;
  exportMode: ExportMode;
  isFinal: boolean;
  prompt: string;
  width: number;
  height: number;
};

export type ExportMode = 'finals' | 'all';
export const EXPORT_SVG_DIRECTORY = 'svg';
export const EXPORT_PAGES_DIRECTORY = 'pages';

export type ExportArchiveEntry = {
  svgPath: string;
  pagePath: string;
  svgBytes: Uint8Array;
  pageBytes: Uint8Array;
};

export function buildExportArchiveEntries(entries: ExportArchiveEntry[]) {
  const archiveEntries: Record<string, Uint8Array> = {};
  for (const entry of entries) {
    archiveEntries[entry.svgPath] = entry.svgBytes;
    archiveEntries[entry.pagePath] = entry.pageBytes;
  }
  return archiveEntries;
}

type ExportCandidateRecord = {
  id: string;
  batchId: string;
  variantNumber: number;
  promptUsed: string;
  status: string;
  normalizedPath: string | null;
  width: number | null;
  height: number | null;
  batch: { name: string };
};

type ExportSubjectRecord = {
  id: string;
  position: number;
  rawSubject: string;
  slug: string;
  candidates: ExportCandidateRecord[];
  finalSelection: { candidateId: string; candidate: ExportCandidateRecord } | null;
};

export function normalizeExportMode(value: unknown): ExportMode {
  if (value === undefined || value === null || value === 'finals') return 'finals';
  if (value === 'all') return 'all';
  throw new Error('Export mode must be either finals or all.');
}

function isExportableCandidate(candidate: ExportCandidateRecord) {
  return candidate.status === 'succeeded' && Boolean(candidate.normalizedPath);
}

export function getExportableCandidates(subject: ExportSubjectRecord, exportMode: ExportMode) {
  const candidates = exportMode === 'all'
    ? subject.candidates
    : subject.finalSelection ? [subject.finalSelection.candidate] : [];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.id) || !isExportableCandidate(candidate)) return false;
    seen.add(candidate.id);
    return true;
  });
}

export function buildExportFileName(
  sequence: number,
  subject: Pick<ExportSubjectRecord, 'position' | 'rawSubject' | 'slug'>,
  candidate: Pick<ExportCandidateRecord, 'variantNumber'>,
  exportMode: ExportMode,
) {
  const subjectName = safeDownloadName(
    subject.slug.trim() || subject.rawSubject.trim() || `subject-${subject.position}`,
    `subject-${subject.position}`,
  );
  const variantSuffix = exportMode === 'all' ? `-v${String(candidate.variantNumber).padStart(2, '0')}` : '';
  return `${String(sequence).padStart(3, '0')}-${subjectName}${variantSuffix}.svg`;
}

export function buildPageFileName(svgFileName: string) {
  return svgFileName.replace(/\.svg$/i, '.png');
}

export function buildSvgArchivePath(fileName: string) {
  return `${EXPORT_SVG_DIRECTORY}/${fileName}`;
}

export function buildPageArchivePath(svgFileName: string) {
  return `${EXPORT_PAGES_DIRECTORY}/${buildPageFileName(svgFileName)}`;
}

export function buildPdfFileName(bookTitle: string, version: number) {
  return `${safeDownloadName(bookTitle, 'book')}-v${version}.pdf`;
}

export function buildPdfArchivePath(fileName: string) {
  return fileName;
}

/** @deprecated Use buildSvgArchivePath for the clean SVG delivery path. */
export function buildExportArchivePath(fileName: string) {
  return buildSvgArchivePath(fileName);
}

export async function queueBookExport(bookId: string, profile = 'clean_line_art', requestedExportMode: unknown = 'finals', requestedPageSize: unknown = undefined, db: Database = prisma) {
  return transaction(db, async (db) => {
  await activeBook(db, bookId, true);
  const exportMode = normalizeExportMode(requestedExportMode);
  const pageSize: ResolvedExportSize = resolveExportSize(requestedPageSize);
  const book = await db.kdpBook.findUnique({
    where: { id: bookId },
    include: {
      brand: { select: { id: true, name: true, artDirectorPrompt: true } },
      subjects: {
        orderBy: { position: 'asc' },
        include: {
          finalSelection: { include: { candidate: { include: { batch: true } } } },
          candidates: { orderBy: { createdAt: 'asc' }, include: { batch: true } },
        },
      },
      imports: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for export.');

  const missing = book.subjects.filter((subject) => getExportableCandidates(subject, exportMode).length === 0);
  const entries: ExportSnapshot['entries'] = [];
  let sequence = 0;

  for (const subject of book.subjects) {
    for (const candidate of getExportableCandidates(subject, exportMode)) {
      if (!candidate.normalizedPath) continue;
      sequence += 1;
      const fileName = buildExportFileName(sequence, subject, candidate, exportMode);
      const pageFileName = buildPageFileName(fileName);
      const svgPath = buildSvgArchivePath(fileName);
      const pagePath = buildPageArchivePath(fileName);
      entries.push({
        assetKey: candidate.normalizedPath,
        subjectId: subject.id,
        candidateId: candidate.id,
        manifest: {
          position: subject.position,
          subject: subject.rawSubject,
          slug: subject.slug,
          candidateId: candidate.id,
          batchId: candidate.batchId,
          batchName: candidate.batch.name,
          fileName,
          svgPath,
          pageFileName,
          pagePath,
          format: 'svg',
          pageFormat: 'png',
          pageProfile: CANVA_PAGE_PROFILE,
          pageWidth: pageSize.widthPx,
          pageHeight: pageSize.heightPx,
          exportMode,
          isFinal: subject.finalSelection?.candidateId === candidate.id,
          prompt: candidate.promptUsed,
          width: candidate.width || KDP_WIDTH,
          height: candidate.height || KDP_HEIGHT,
        },
      });
    }
  }
  if (!entries.length) {
    throw new Error(exportMode === 'all'
      ? 'Generate at least one succeeded image before exporting all candidates.'
      : 'Choose at least one final image before exporting.');
  }

  const latest = await db.kdpExport.findFirst({ where: { bookId }, orderBy: { version: 'desc' }, select: { version: true } });
  const version = (latest?.version || 0) + 1;
  const pdfFileName = buildPdfFileName(book.title, version);
  const missingSubjects = missing.map((subject) => ({
    position: subject.position,
    subject: subject.rawSubject,
    reason: exportMode === 'all' ? 'No succeeded candidate with a converted SVG' : subject.finalSelection ? 'Final image is not ready as an SVG' : 'No final image selected',
  }));
  const prompts = book.subjects.map((subject) => ({
    position: subject.position,
    subject: subject.rawSubject,
    selectedCandidateId: subject.finalSelection?.candidateId || null,
    selectedPrompt: subject.finalSelection?.candidate.promptUsed || null,
    candidates: subject.candidates.map((candidate) => ({
      candidateId: candidate.id,
      batchId: candidate.batchId,
      batchName: candidate.batch.name,
      variantNumber: candidate.variantNumber,
      status: candidate.status,
      prompt: candidate.promptUsed,
    })),
  }));
  const sources = book.imports.map((input) => ({
    id: input.id,
    format: input.sourceFormat,
    createdAt: input.createdAt.toISOString(),
    sourceText: input.sourceText,
    detectedDirections: input.detectedDirections,
  }));
  const manifest = {
    version,
    bookId,
    bookTitle: book.title,
    brand: book.brand ? { id: book.brand.id, name: book.brand.name } : null,
    brandOverride: book.brandOverride,
    generatedAt: new Date().toISOString(),
    exportMode,
    profile,
    delivery: {
      directories: { svg: EXPORT_SVG_DIRECTORY, pages: EXPORT_PAGES_DIRECTORY },
      pageProfile: CANVA_PAGE_PROFILE,
      pageFormat: 'png',
      pageWidth: pageSize.widthPx,
      pageHeight: pageSize.heightPx,
      pageSize: {
        width: pageSize.width,
        height: pageSize.height,
        unit: pageSize.unit,
        dpi: EXPORT_PAGE_DPI,
      },
      pdf: {
        fileName: pdfFileName,
        path: buildPdfArchivePath(pdfFileName),
        profile: PDF_PAGE_PROFILE,
        format: 'pdf',
        pageCount: entries.length,
        pageWidthPoints: pageSize.widthPoints,
        pageHeightPoints: pageSize.heightPoints,
        sourceAspectRatio: `${pageSize.widthPx}:${pageSize.heightPx}`,
      },
    },
    includedCount: entries.length,
    missingCount: missing.length,
    subjects: entries.map((entry) => entry.manifest),
    missingSubjects,
    prompts,
    sources,
    book: {
      id: book.id,
      title: book.title,
      audience: book.audience,
      brand: book.brand,
      brandOverride: book.brandOverride,
      exportMode,
      profile,
    },
  };

  const record = await db.kdpExport.create({
    data: { bookId, version, status: 'queued', exportMode, profile, archivePath: '', manifest: jsonValue(manifest), snapshot: jsonValue({ entries, pageSize, pdfFileName }), includedCount: entries.length, missingCount: missing.length, bytes: 0 },
  });
  await db.kdpExportItem.createMany({ data: entries.map((entry) => ({ exportId: record.id, subjectId: entry.subjectId, candidateId: entry.candidateId, position: entry.manifest.position, subjectName: entry.manifest.subject, slug: entry.manifest.slug, fileName: entry.manifest.fileName, prompt: entry.manifest.prompt, width: entry.manifest.width, height: entry.manifest.height })) });
  await db.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
  return { id: record.id, version, status: 'queued', exportMode, includedCount: entries.length, missingCount: missing.length, statusUrl: `/api/exports/${record.id}` };
  });
}

type ExportSnapshot = {
  entries: Array<{ assetKey: string; manifest: ManifestEntry; subjectId: string; candidateId: string }>;
  pageSize: ResolvedExportSize;
  pdfFileName: string;
};

export async function processQueuedExports(bookId?: string) {
  const now = new Date();
  const eligible = { ...(bookId ? { bookId } : {}), book: { status: 'active' }, OR: [{ status: 'queued', availableAt: { lte: now } }, { status: 'running', leaseExpiresAt: { lt: now } }] };
  const record = await prisma.kdpExport.findFirst({ where: eligible, orderBy: { createdAt: 'asc' } });
  if (!record) return 0;
  const leaseToken = randomUUID();
  const lease = () => new Date(Date.now() + 5 * 60_000);
  const claimed = await prisma.kdpExport.updateMany({ where: { id: record.id, ...eligible }, data: { status: 'running', leaseToken, leaseExpiresAt: lease(), errorMessage: null } });
  if (!claimed.count) return 0;
  const heartbeat = setInterval(() => { void prisma.kdpExport.updateMany({ where: { id: record.id, leaseToken }, data: { leaseExpiresAt: lease() } }).catch(() => undefined); }, 30_000);
  const archivePath = joinStorageKey(exportStoragePath(record.bookId), `${record.id}/${leaseToken}.zip`);
  let retained = false;
  try {
    if (!record.snapshot) throw new Error('Export snapshot is missing.');
    const snapshot = record.snapshot as unknown as ExportSnapshot;
    const entries: ExportArchiveEntry[] = [];
    for (const entry of snapshot.entries) {
      const svgBytes = await readStorageFile(entry.assetKey);
      const pageBytes = await composeCanvaPage(svgBytes, snapshot.pageSize);
      entries.push({ svgPath: entry.manifest.svgPath, pagePath: entry.manifest.pagePath, svgBytes, pageBytes });
    }
    const archiveEntries = buildExportArchiveEntries(entries);
    archiveEntries[buildPdfArchivePath(snapshot.pdfFileName)] = await bindCanvaPagesToPdf(entries.map((entry) => Buffer.from(entry.pageBytes)), snapshot.pageSize);
    const archive = Buffer.from(zipSync(archiveEntries, { level: 6 }));
    await writeStorageFile(archivePath, archive, 'application/zip');
    retained = await prisma.$transaction(async (tx) => {
      await activeBook(tx, record.bookId, true);
      const saved = await tx.kdpExport.updateMany({ where: { id: record.id, status: 'running', leaseToken }, data: { status: 'completed', archivePath, bytes: archive.byteLength, leaseToken: null, leaseExpiresAt: null } });
      if (saved.count) await tx.kdpBook.update({ where: { id: record.bookId }, data: { lastActivityAt: new Date() } });
      return saved.count === 1;
    });
  } catch (error) {
    await prisma.kdpExport.updateMany({ where: { id: record.id, leaseToken }, data: { status: 'failed', errorMessage: error instanceof Error ? error.message : 'Export could not be prepared.', leaseToken: null, leaseExpiresAt: null } });
  } finally {
    clearInterval(heartbeat);
    if (!retained) await removeStorageObject(archivePath).catch(() => undefined);
  }
  return 1;
}

export async function retryExport(exportId: string, db: Database) {
  const record = await db.kdpExport.findUnique({ where: { id: exportId }, select: { bookId: true, snapshot: true } });
  if (!record) throw new ApiError(404, 'EXPORT_NOT_FOUND', 'Export not found.');
  await activeBook(db, record.bookId, true);
  if (!record.snapshot) throw new ApiError(409, 'SNAPSHOT_MISSING', 'This export has no recoverable snapshot.');
  const updated = await db.kdpExport.updateMany({ where: { id: exportId, status: 'failed' }, data: { status: 'queued', errorMessage: null, availableAt: new Date(), leaseToken: null, leaseExpiresAt: null } });
  if (!updated.count) throw new ApiError(409, 'EXPORT_NOT_FAILED', 'Only failed exports can be retried.');
  return { id: exportId, status: 'queued', statusUrl: `/api/exports/${exportId}` };
}
