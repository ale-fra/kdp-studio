'use client';

import { IMAGE_MODELS, generationSummary, imageModelPresentation } from '@/lib/image-models';

export function ImageModelBadge({ model }: { model: string | null | undefined }) {
  const presentation = imageModelPresentation(model);
  return <span className={`image-model-badge model-${presentation.tone}`} title={model || undefined}>{presentation.label}</span>;
}

export function ImageModelSelector({ value, onChange, variants, subjectCount, showSummary = true }: {
  value: string[];
  onChange: (models: string[]) => void;
  variants: number;
  subjectCount?: number;
  showSummary?: boolean;
}) {
  return <fieldset className="image-model-selector">
    <legend>Image models</legend>
    <p className="muted">Select one or both. Each model generates the full set of variants using the same prompts.</p>
    <div className="image-model-options">
      {IMAGE_MODELS.map((model) => <label key={model.id} className={`image-model-option model-${model.tone} ${value.includes(model.id) ? 'chosen' : ''}`}>
        <input type="checkbox" checked={value.includes(model.id)} onChange={(event) => onChange(IMAGE_MODELS.filter((option) => option.id === model.id ? event.target.checked : value.includes(option.id)).map((option) => option.id))} />
        <ImageModelBadge model={model.id} />
        <span>{variants} {variants === 1 ? 'variant' : 'variants'}</span>
      </label>)}
    </div>
    {showSummary ? <p className={`image-model-summary ${value.length ? '' : 'invalid'}`} aria-live="polite">{generationSummary(value, variants, subjectCount)}</p> : null}
  </fieldset>;
}
