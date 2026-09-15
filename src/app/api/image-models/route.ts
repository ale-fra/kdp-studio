import { NextResponse } from 'next/server';
import { defaultImageModels } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ defaultImageModels: defaultImageModels() });
}
