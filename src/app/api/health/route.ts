import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAiProvider } from '@/lib/ai/openai-oauth';
import { ensureStorage } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let database: 'ok' | 'error' = 'ok';
  let storage: 'ok' | 'error' = 'ok';
  try { await prisma.$queryRaw`SELECT 1`; } catch { database = 'error'; }
  try { await ensureStorage(); } catch { storage = 'error'; }
  const ok = database === 'ok' && storage === 'ok';
  return NextResponse.json({ ok, database, storage, provider: createAiProvider().name, worker: process.env.WORKER_ID || 'not reported' }, { status: ok ? 200 : 503 });
}
