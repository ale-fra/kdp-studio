export const SVG_CONVERSION_STATUSES = ['vectorization_queued', 'vectorizing'] as const;

type CandidateImageRecord = {
  id: string;
  status: string;
  normalizedPath: string | null;
  vectorizationInputPath: string | null;
  updatedAt?: Date | string | null;
};

export function isSvgConversionStatus(status: string) {
  return SVG_CONVERSION_STATUSES.includes(status as (typeof SVG_CONVERSION_STATUSES)[number]);
}

/**
 * The SVG is the permanent asset. While it is being traced, the normalized
 * PNG in staging is safe to serve as a read-only review preview.
 */
export function candidateAssetPath(candidate: Pick<CandidateImageRecord, 'status' | 'normalizedPath' | 'vectorizationInputPath'>) {
  if (candidate.normalizedPath) return candidate.normalizedPath;
  if (isSvgConversionStatus(candidate.status) && candidate.vectorizationInputPath) return candidate.vectorizationInputPath;
  return null;
}

export function candidateImageUrl(candidate: CandidateImageRecord) {
  if (!candidateAssetPath(candidate)) return null;
  const updatedAt = candidate.updatedAt instanceof Date
    ? candidate.updatedAt.getTime()
    : candidate.updatedAt
      ? Date.parse(candidate.updatedAt)
      : Number.NaN;
  const version = Number.isFinite(updatedAt) ? String(updatedAt) : candidate.status;
  return `/api/candidates/${candidate.id}/image?v=${encodeURIComponent(version)}`;
}
