export type InputFormat = 'csv' | 'text' | 'numbered' | 'combined' | 'llm';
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

export type ParseResult = {
  format: InputFormat;
  subjects: ParsedSubject[];
  detectedDirections?: string;
  warnings: ParseWarning[];
  errors: ParseWarning[];
  needsLlmFallback: boolean;
};

export type PreparedPrompts = {
  canonicalPrompt: string;
  variants: string[];
  analysis?: Record<string, unknown>;
  warnings?: ParseWarning[];
};
