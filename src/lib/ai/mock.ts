import { buildDeterministicPrompts } from '../prompt-builder';
import { parseSubjectInput } from '../parser';
import type { ParsedImportDraft, ParsedSubject, PreparedPrompts, PromptPreparationContext } from '../types';
import type { AiProvider, GeneratedImage } from './types';

function svgForPrompt(prompt: string) {
  const safe = prompt.replace(/[<&>]/g, '').slice(0, 100);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536" viewBox="0 0 1024 1536"><rect width="1024" height="1536" fill="white"/><rect x="80" y="180" width="864" height="1176" rx="48" fill="none" stroke="black" stroke-width="18"/><text x="512" y="760" text-anchor="middle" font-family="sans-serif" font-size="32" fill="black">${safe}</text></svg>`;
}

export function createMockProvider(): AiProvider {
  return {
    name: 'mock',
    model: 'mock',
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
    async generateImage(prompt: string): Promise<GeneratedImage> {
      return {
        buffer: Buffer.from(svgForPrompt(prompt)),
        extension: 'svg',
        contentType: 'image/svg+xml',
        provider: 'mock',
        model: 'mock',
      };
    },
  };
}
