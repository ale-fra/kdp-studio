import { apiHandler, ApiError } from '@/lib/api';
import { listMazes } from '@/lib/maze-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async request => Response.json(await listMazes(new URL(request.url))));
export const POST = apiHandler(async () => {
  throw new ApiError(410, 'MAZE_SAVE_PAUSED', 'Saving mazes to Books is paused. Download the maze and solution as a ZIP.');
});
