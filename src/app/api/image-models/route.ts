import { NextResponse } from 'next/server';
import { defaultImageModels } from '@/lib/config';
import { apiHandler } from '@/lib/api';

export const dynamic = 'force-dynamic';

export const GET = apiHandler(async () => {
  return NextResponse.json({ defaultImageModels: defaultImageModels() });
});
