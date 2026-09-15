// Public model identifiers and presentation only. Provider configuration stays server-side.
export const IMAGE_MODELS = [
  { id: 'gpt-image-2', label: '2.0', tone: 'blue' },
  { id: 'gpt-image-2.5-flare', label: '2.5 Flare', tone: 'violet' },
] as const;

export type ImageModel = typeof IMAGE_MODELS[number]['id'];

export function parseImageModels(value: unknown): ImageModel[] {
  if (!Array.isArray(value) || !value.length || value.length > IMAGE_MODELS.length
    || value.some((id) => !IMAGE_MODELS.some((model) => model.id === id))) {
    throw new Error('Select 2.0, 2.5 Flare, or both image models.');
  }
  return IMAGE_MODELS.filter((model) => value.includes(model.id)).map((model) => model.id);
}

export function imageModelPresentation(model: string | null | undefined) {
  return IMAGE_MODELS.find((option) => option.id === model)
    || { id: model, label: model || 'Model not recorded', tone: 'neutral' };
}

export function generationSummary(models: readonly string[], variants: number, subjectCount?: number) {
  if (!models.length) return 'Select at least one image model.';
  const perSubject = models.length * variants;
  const breakdown = models.map((model) => `${variants} × ${imageModelPresentation(model).label}`).join(' + ');
  return `${breakdown} = ${perSubject} images per subject${subjectCount === undefined ? '.' : ` · ${perSubject * subjectCount} images in total.`}`;
}
