import { slugify } from './config';
import type { ParsedSubject, PreparedPrompts } from './types';

const BASE_STYLE = [
  'senior-friendly adult coloring book interior for the US KDP market',
  'clean black-and-white line art on a pure white background',
  'smooth bold outer contour, uniform medium-thick black lines',
  'large comfortable enclosed coloring areas and clear object recognition',
  'simple accessible composition with generous white margins',
  'no text, logos, watermarks, gray shading, gradients, cross-hatching, shadows, photorealism, or unrelated objects',
].join('; ');

export function normalizeSubjectName(value: string) {
  return value
    .replace(/^\s*\d{1,3}[.)\-:]\s*/, '')
    .replace(/^(?:a|an|the|one)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || 'subject';
}

export function buildDeterministicPrompts(
  globalDirections: string,
  subject: ParsedSubject,
  variantCount = 3,
): PreparedPrompts {
  const normalizedName = normalizeSubjectName(subject.rawSubject);
  const localConstraints = [subject.constraints, subject.variantNotes].filter(Boolean).join('; ');
  const shared = [
    BASE_STYLE,
    globalDirections.trim() ? `General directions: ${globalDirections.trim()}` : '',
    `Primary subject: ${subject.rawSubject}`,
    localConstraints ? `Subject-specific constraints: ${localConstraints}` : '',
    'Keep exactly the requested subject and do not invent extra objects.',
  ].filter(Boolean).join('. ');

  const canonicalPrompt = `${shared}. Create a clear, calm, complete subject with no cropping.`;
  const variants = [
    `${canonicalPrompt} Variant 1: centered upright composition, balanced silhouette, large and easy to color.`,
    `${canonicalPrompt} Variant 2: gentle diagonal composition with natural but uncluttered asymmetry and ample margins.`,
    `${canonicalPrompt} Variant 3: gently tilted or slightly wider composition, visually calm and fully visible on a portrait page.`,
    `${canonicalPrompt} Variant 4: centered three-quarter composition with a clear silhouette, generous white space, and balanced visual weight.`,
    `${canonicalPrompt} Variant 5: slightly lower placement with a calm open composition, fully visible subject, and generous margins.`,
  ].slice(0, Math.max(1, Math.min(5, variantCount)));

  return { canonicalPrompt, variants, analysis: { normalizedName, source: 'deterministic' } };
}

export function subjectSlug(value: string) {
  return slugify(normalizeSubjectName(value));
}

export function promptPreparationUserPrompt(globalDirections: string, subject: ParsedSubject, variantCount = 3) {
  return [
    'Prepare prompts for one senior-friendly KDP coloring-book subject.',
    `Return only JSON with this shape: {"canonical_prompt":"...","variants":[${Array.from({ length: variantCount }, () => '"..."').join(',')}],"analysis":{"normalized_name":"..."}}.`,
    `The ${variantCount} variants must preserve the exact subject and explicit constraints, changing only composition/orientation/balance.`,
    'Use clear black-and-white line-art language, large areas, generous margins, and no invented objects.',
    `General directions: ${globalDirections || '(none provided)'}`,
    `Subject: ${subject.rawSubject}`,
    `Constraints: ${subject.constraints || '(none provided)'}`,
    `Variant notes: ${subject.variantNotes || '(none provided)'}`,
    `Required variant count: ${variantCount}`,
  ].join('\n');
}
