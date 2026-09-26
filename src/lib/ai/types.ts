import type { ParsedImportDraft, ParsedSubject, PreparedPrompts, PromptPreparationContext } from '../types';
import type { CoverPromptInput, CoverReferenceImage, CoverStyleAnalysisInput } from '../cover-prompt';

export type GeneratedImage = {
  buffer: Buffer;
  extension: 'png' | 'jpg' | 'webp' | 'svg';
  contentType: string;
  provider: string;
  model: string;
  requestId?: string;
  reportedModel?: string;
  reportedQuality?: string;
};

export type ImageInput = { buffer: Buffer; contentType: string; filename: string };
export type ImageEditInput = { prompt: string; image: ImageInput; references?: ImageInput[]; size?: string; quality?: string };

export type AiProvider = {
  name: string;
  model?: string;
  suggestMazeName(input: { imageDataUrl: string; sourceName: string }): Promise<string>;
  chatJson(systemPrompt: string, userPrompt: string): Promise<unknown>;
  parseUnstructuredSubjects(input: string): Promise<ParsedImportDraft>;
  prepareSubjectPrompts(context: PromptPreparationContext, subject: ParsedSubject, variantCount: number): Promise<PreparedPrompts>;
  analyzeCoverStyle(input: CoverStyleAnalysisInput): Promise<string>;
  prepareCoverPrompt(input: CoverPromptInput): Promise<string>;
  generateImage(prompt: string): Promise<GeneratedImage>;
  editImage(input: ImageEditInput): Promise<GeneratedImage>;
};

export type { CoverReferenceImage };
