import sharp from 'sharp';
import { zipSync } from 'fflate';
import { prisma } from './prisma';
import { KDP_HEIGHT, KDP_WIDTH } from './config';
import { exportStoragePath, joinStorageKey, readStorageFile, removeStorageObject, safeDownloadName, writeStorageFile } from './storage';

type ManifestEntry = {
  position: number;
  subject: string;
  slug: string;
  candidateId: string;
  batchId: string;
  fileName: string;
  format: 'svg';
  prompt: string;
  width: number;
  height: number;
};

export async function createBookExport(bookId: string, profile = 'clean_line_art') {
  const book = await prisma.kdpBook.findUnique({
    where: { id: bookId },
    include: {
      brand: { select: { id: true, name: true, artDirectorPrompt: true } },
      subjects: {
        orderBy: { position: 'asc' },
        include: { finalSelection: { include: { candidate: true } } },
      },
      imports: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!book) throw new Error('Book not found.');
  if (book.status !== 'active') throw new Error('This book is not available for export.');

  const missing = book.subjects.filter((subject) => !subject.finalSelection || subject.finalSelection.candidate.status !== 'succeeded' || !subject.finalSelection.candidate.normalizedPath);
  const entries: Array<{ path: string; bytes: Buffer; manifest: ManifestEntry; subjectId: string; candidateId: string }> = [];

  for (const subject of book.subjects) {
    const candidate = subject.finalSelection?.candidate;
    if (!candidate?.normalizedPath || candidate.status !== 'succeeded') continue;
    const bytes = await readStorageFile(candidate.normalizedPath);
    const metadata = await sharp(bytes).metadata();
    const fileName = 'final.svg';
    entries.push({
      path: `${String(subject.position).padStart(3, '0')}-${safeDownloadName(subject.slug)}/${fileName}`,
      bytes,
      subjectId: subject.id,
      candidateId: candidate.id,
      manifest: {
        position: subject.position,
        subject: subject.rawSubject,
        slug: subject.slug,
        candidateId: candidate.id,
        batchId: candidate.batchId,
        fileName,
        format: 'svg',
        prompt: candidate.promptUsed,
        width: metadata.width || KDP_WIDTH,
        height: metadata.height || KDP_HEIGHT,
      },
    });
  }
  if (!entries.length) throw new Error('Choose at least one final image before exporting.');

  const latest = await prisma.kdpExport.findFirst({ where: { bookId }, orderBy: { version: 'desc' }, select: { version: true } });
  const version = (latest?.version || 0) + 1;
  const missingSubjects = missing.map((subject) => ({ position: subject.position, subject: subject.rawSubject, reason: 'No final image selected' }));
  const manifest = {
    version,
    bookId,
    bookTitle: book.title,
    brand: book.brand ? { id: book.brand.id, name: book.brand.name } : null,
    brandOverride: book.brandOverride,
    generatedAt: new Date().toISOString(),
    profile,
    includedCount: entries.length,
    missingCount: missing.length,
    subjects: entries.map((entry) => entry.manifest),
    missingSubjects,
  };
  const prompts = book.subjects.map((subject) => ({
    position: subject.position,
    subject: subject.rawSubject,
    selectedCandidateId: subject.finalSelection?.candidateId || null,
    selectedPrompt: subject.finalSelection?.candidate.promptUsed || null,
  }));
  const sources = book.imports.map((input) => ({ id: input.id, format: input.sourceFormat, createdAt: input.createdAt, sourceText: input.sourceText, detectedDirections: input.detectedDirections }));

  const archiveEntries: Record<string, Uint8Array> = {};
  for (const entry of entries) archiveEntries[entry.path] = entry.bytes;
  const root = safeDownloadName(book.title) || 'book';
  archiveEntries['_metadata/manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2));
  archiveEntries['_metadata/prompts.json'] = Buffer.from(JSON.stringify(prompts, null, 2));
  archiveEntries['_metadata/sources.json'] = Buffer.from(JSON.stringify(sources, null, 2));
  archiveEntries['_metadata/book.json'] = Buffer.from(JSON.stringify({
    id: book.id,
    title: book.title,
    audience: book.audience,
    brand: book.brand,
    brandOverride: book.brandOverride,
    profile,
  }, null, 2));
  const archive = Buffer.from(zipSync(archiveEntries, { level: 6 }));
  const archivePath = joinStorageKey(exportStoragePath(bookId), `${root}-v${version}.zip`);
  try {
    await writeStorageFile(archivePath, archive, 'application/zip');
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { status: true } });
    if (!currentBook || currentBook.status !== 'active') throw new Error('Book deletion started before the export could be saved.');

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.kdpExport.create({
        data: { bookId, version, status: 'completed', profile, archivePath, manifest, includedCount: entries.length, missingCount: missing.length, bytes: archive.length },
      });
      await tx.kdpExportItem.createMany({ data: entries.map((entry) => ({ exportId: created.id, subjectId: entry.subjectId, candidateId: entry.candidateId, position: entry.manifest.position, subjectName: entry.manifest.subject, slug: entry.manifest.slug, fileName: entry.manifest.fileName, prompt: entry.manifest.prompt, width: entry.manifest.width, height: entry.manifest.height })) });
      await tx.kdpBook.update({ where: { id: bookId }, data: { lastActivityAt: new Date() } });
      return created;
    });
    return record;
  } catch (error) {
    const currentBook = await prisma.kdpBook.findUnique({ where: { id: bookId }, select: { status: true } }).catch(() => null);
    if (!currentBook || currentBook.status !== 'active') await removeStorageObject(archivePath).catch(() => undefined);
    throw error;
  }
}
