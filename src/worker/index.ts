import 'dotenv/config';
import { WORKER_POLL_MS } from '@/lib/config';
import { processQueuedPrompts } from '@/lib/prompt-service';
import { processQueuedAutomaticGenerations, processQueuedCandidates } from '@/lib/generation-service';

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
let stopping = false;

process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });

export async function processQueueOnce() {
  const prompts = await processQueuedPrompts();
  const automaticGenerations = await processQueuedAutomaticGenerations();
  const candidates = await processQueuedCandidates();
  return { prompts, automaticGenerations, candidates };
}

async function main() {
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

if (process.argv[1]?.endsWith('src/worker/index.ts')) void main();
