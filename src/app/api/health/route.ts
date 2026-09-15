import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAiProvider } from '@/lib/ai/openai-oauth';
import { ensureStorage } from '@/lib/storage';
import { validateVectorizerConfiguration } from '@/lib/vectorizer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let database: 'ok' | 'error' = 'ok';
  let storage: 'ok' | 'error' = 'ok';
  let svgConfiguration: 'ok' | 'error' = 'ok';
  let databaseName: string | null = null;
  try {
    const [connection] = await prisma.$queryRaw<{ databaseName: string }[]>`SELECT current_database() AS "databaseName"`;
    databaseName = connection.databaseName;
    if (process.env.NODE_ENV === 'production' && databaseName !== 'kdp_image_studio') database = 'error';
  } catch { database = 'error'; }
  try { await ensureStorage(); } catch { storage = 'error'; }
  try { validateVectorizerConfiguration(); } catch { svgConfiguration = 'error'; }
  const ok = database === 'ok' && storage === 'ok' && svgConfiguration === 'ok';
  return NextResponse.json({ ok, database, databaseName, storage, svgConfiguration, provider: createAiProvider().name, worker: process.env.WORKER_ID || 'not reported' }, { status: ok ? 200 : 503 });
}
