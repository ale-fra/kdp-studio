import type { ParsedImportDraft, ParsedSubject, PreparedPrompts, PromptPreparationContext } from '../types';

export type GeneratedImage = {
  buffer: Buffer;
  extension: 'png' | 'jpg' | 'webp' | 'svg';
  contentType: string;
  provider: string;
  model: string;
  requestId?: string;
};

export type AiProvider = {
  name: string;
  model?: string;
  chatJson(systemPrompt: string, userPrompt: string): Promise<unknown>;
  parseUnstructuredSubjects(input: string): Promise<ParsedImportDraft>;
  prepareSubjectPrompts(context: PromptPreparationContext, subject: ParsedSubject, variantCount: number): Promise<PreparedPrompts>;
  generateImage(prompt: string): Promise<GeneratedImage>;
};
