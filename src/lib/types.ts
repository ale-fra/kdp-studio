export type InputFormat = 'csv' | 'text' | 'numbered' | 'combined' | 'editorial_order' | 'llm';
export type ImportMode = 'append' | 'review';

export type ParseWarning = {
  code: string;
  message: string;
  position?: number;
};

export type ParsedSubject = {
  position?: number;
  rawSubject: string;
  constraints?: string;
  variantNotes?: string;
};

export type ParsedImportDraft = {
  title?: string;
  detectedDirections?: string;
  subjects: ParsedSubject[];
};

export type BookSubjectReference = {
  rawSubject: string;
  constraints?: string | null;
  variantNotes?: string | null;
};

export type PromptPreparationContext = {
  brandName?: string | null;
  brandPrompt?: string | null;
  bookOverride?: string | null;
  globalDirections: string;
  detectedDirections?: string | null;
  bookTitle?: string | null;
  bookSubjects?: BookSubjectReference[];
};

export type ParseResult = {
  format: InputFormat;
  subjects: ParsedSubject[];
  detectedTitle?: string;
  detectedDirections?: string;
  warnings: ParseWarning[];
  errors: ParseWarning[];
  needsLlmFallback: boolean;
};

/**
 * A variant can either be a composition-only instruction layered on top of
 * the canonical prompt, or an already compiled prompt from a legacy/chat
 * revision. The format is persisted on the revision so historical work can
 * be replayed without guessing.
 */
export type PromptVariantFormat = 'delta' | 'full';

export type PreparedPrompts = {
  subject: string;
  specificInstruction: string;
  canonicalPrompt: string;
  variants: string[];
  variantFormat: PromptVariantFormat;
  warnings?: ParseWarning[];
};
