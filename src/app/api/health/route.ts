import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAiProvider } from '@/lib/ai/openai-oauth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let database: 'ok' | 'error' = 'ok';
  try { await prisma.$queryRaw`SELECT 1`; } catch { database = 'error'; }
  return NextResponse.json({ ok: database === 'ok', database, provider: createAiProvider().name, worker: process.env.WORKER_ID || 'not reported' }, { status: database === 'ok' ? 200 : 503 });
}
