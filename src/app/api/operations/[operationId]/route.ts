import { apiHandler } from '@/lib/api';
import { getOperation } from '@/lib/operation-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ operationId: string }> }) => Response.json(await getOperation((await params).operationId)));
