import 'dotenv/config';
import { WORKER_POLL_MS } from '@/lib/config';
import { processQueuedPrompts } from '@/lib/prompt-service';
import { getOldestPendingSubject, processQueuedAutomaticGenerations, processQueuedCandidatesForSubject } from '@/lib/generation-service';
import { processQueuedVectorizations } from '@/lib/vectorization-service';
import { processQueuedCovers } from '@/lib/cover-generation-service';
import { processQueuedExports } from '@/lib/exporter';
import { processQueuedStyles } from '@/lib/operation-service';
import { processQueuedCoverPreparations } from '@/lib/cover-workflow';
import { ensureStorage } from '@/lib/storage';
import { validateVectorizerConfiguration } from '@/lib/vectorizer';

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
let stopping = false;
let vectorizationInFlight: Promise<number> | null = null;
let coverGenerationInFlight: Promise<number> | null = null;
let exportInFlight: Promise<number> | null = null;
let styleInFlight: Promise<number> | null = null;
let coverPreparationInFlight: Promise<number> | null = null;

process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });

const emptyAutomaticGenerations = () => ({ batchCount: 0, queuedSubjectCount: 0, attemptedSubjectCount: 0 });

function kickVectorizationWork() {
  if (vectorizationInFlight) return;
  vectorizationInFlight = processQueuedVectorizations()
    .catch((error) => {
      console.error('KDP vectorization queue failed:', error instanceof Error ? error.message : error);
      return 0;
    })
    .finally(() => { vectorizationInFlight = null; });
}

function kickCoverGenerationWork() {
  if (coverGenerationInFlight) return;
  coverGenerationInFlight = processQueuedCovers()
    .catch((error) => {
      console.error('KDP cover generation queue failed:', error instanceof Error ? error.message : error);
      return 0;
    })
    .finally(() => { coverGenerationInFlight = null; });
}

async function processPendingSubject(subjectId: string) {
  // Keep image generation subject-scoped. SVG conversion is deliberately
  // independent and is kicked off by the background queue below.
  const candidates = await processQueuedCandidatesForSubject(subjectId);
  return { candidates };
}

export async function processQueueOnce() {
  // SVG conversion is independent from the subject gate and must not delay
  // prompt preparation or image generation for the next subject.
  kickVectorizationWork();
  kickCoverGenerationWork();
  if (!coverPreparationInFlight) coverPreparationInFlight = processQueuedCoverPreparations().catch((error) => { console.error('Cover preparation failed:', error); return 0; }).finally(() => { coverPreparationInFlight = null; });
  if (!exportInFlight) exportInFlight = processQueuedExports().catch((error) => { console.error('Export processing failed:', error); return 0; }).finally(() => { exportInFlight = null; });
  if (!styleInFlight) styleInFlight = processQueuedStyles().catch((error) => { console.error('Cover style processing failed:', error); return 0; }).finally(() => { styleInFlight = null; });

  // A subject with pending image-generation candidates owns the worker until
  // those image calls and their retries are complete.
  let subjectId = await getOldestPendingSubject();
  if (subjectId) {
    const work = await processPendingSubject(subjectId);
    return { prompts: 0, automaticGenerations: emptyAutomaticGenerations(), ...work, vectorizations: 0 };
  }

  // Recover a prepared subject before preparing another prompt.
  let automaticGenerations = await processQueuedAutomaticGenerations();
  if (automaticGenerations.attemptedSubjectCount > 0) {
    subjectId = await getOldestPendingSubject();
    const work = subjectId ? await processPendingSubject(subjectId) : { candidates: 0 };
    return { prompts: 0, automaticGenerations, ...work, vectorizations: 0 };
  }

  // Exactly one prompt is prepared. If it succeeds, immediately move that
  // same subject into automatic generation before the next prompt is claimed.
  const prompts = await processQueuedPrompts();
  if (!prompts) return { prompts, automaticGenerations, candidates: 0, vectorizations: 0 };

  automaticGenerations = await processQueuedAutomaticGenerations();
  subjectId = await getOldestPendingSubject();
  const work = subjectId ? await processPendingSubject(subjectId) : { candidates: 0 };
  return { prompts, automaticGenerations, ...work, vectorizations: 0 };
}

async function main() {
  // Reject invalid tracing settings before any image-generation credits are spent.
  validateVectorizerConfiguration();
  await ensureStorage();
  while (!stopping) {
    try {
      await processQueueOnce();
    } catch (error) {
      console.error('KDP worker iteration failed:', error);
    }
    if (!stopping) await sleep(WORKER_POLL_MS);
  }
  process.exit(0);
}

void main().catch((error) => {
  console.error('KDP worker startup failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
