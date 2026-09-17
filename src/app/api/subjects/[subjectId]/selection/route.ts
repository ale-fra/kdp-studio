import { z } from 'zod';
import { apiHandler, readJson } from '@/lib/api';
import { id } from '@/lib/api-schemas';
import { setFinalSelection } from '@/lib/selection-service';
export const runtime = 'nodejs';
export const PUT = apiHandler(async (request, { params }: { params: Promise<{ subjectId: string }> }) => {
  const input = await readJson(request, z.object({ candidateId: id.nullable() }).strict());
  return Response.json(await setFinalSelection((await params).subjectId, input.candidateId));
});
