import { buildDeterministicPrompts } from '../prompt-builder';
import { buildDeterministicCoverPrompt } from '../cover-prompt';
import { parseSubjectInput } from '../parser';
import type { ParsedImportDraft, ParsedSubject, PreparedPrompts, PromptPreparationContext } from '../types';
import type { CoverPromptInput, CoverStyleAnalysisInput } from '../cover-prompt';
import type { AiProvider, GeneratedImage } from './types';

function svgForPrompt(prompt: string) {
  const safe = prompt.replace(/[<&>]/g, '').slice(0, 100);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536" viewBox="0 0 1024 1536"><rect width="1024" height="1536" fill="white"/><rect x="80" y="180" width="864" height="1176" rx="48" fill="none" stroke="black" stroke-width="18"/><text x="512" y="760" text-anchor="middle" font-family="sans-serif" font-size="32" fill="black">${safe}</text></svg>`;
}

const MOCK_COVER_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export function createMockProvider(model = 'mock'): AiProvider {
  return {
    name: 'mock',
    model,
    async suggestMazeName(input) {
      const name = input.sourceName.replace(/\.svg$/i, '').replace(/[-_]+/g, ' ').trim();
      return name || 'Maze object';
    },
    async chatJson() {
      return {};
    },
    async parseUnstructuredSubjects(input: string) {
      const parsed = parseSubjectInput(input, 'text');
      return {
        title: parsed.detectedTitle,
        detectedDirections: parsed.detectedDirections,
        subjects: parsed.subjects,
      } satisfies ParsedImportDraft;
    },
    async prepareSubjectPrompts(context: PromptPreparationContext, subject: ParsedSubject, variantCount: number): Promise<PreparedPrompts> {
      return buildDeterministicPrompts(context, subject, variantCount);
    },
    async analyzeCoverStyle(input: CoverStyleAnalysisInput) {
      return input.brandDescription?.trim() || 'Soft pastel commercial coloring-book covers with a friendly rounded illustration language, clear high-contrast outlines, simple readable forms, gentle seasonal decoration, and generous uncluttered negative space.';
    },
    async prepareCoverPrompt(input: CoverPromptInput) {
      return buildDeterministicCoverPrompt(input);
    },
    async generateImage(prompt: string): Promise<GeneratedImage> {
      return {
        buffer: Buffer.from(svgForPrompt(prompt)),
        extension: 'svg',
        contentType: 'image/svg+xml',
        provider: 'mock',
        model,
      };
    },
    async editImage(): Promise<GeneratedImage> {
      return {
        buffer: Buffer.from(MOCK_COVER_PNG),
        extension: 'png',
        contentType: 'image/png',
        provider: 'mock',
        model,
      };
    },
  };
}
