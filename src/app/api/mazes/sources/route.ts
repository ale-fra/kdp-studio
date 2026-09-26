import { apiHandler } from '@/lib/api';
import { listMazeSources } from '@/lib/maze-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async request => Response.json(await listMazeSources(new URL(request.url))));
