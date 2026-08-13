import type { ParsedSubject } from '../types';
import { parseModelJson } from '../json';
import { buildDeterministicPrompts, promptPreparationUserPrompt } from '../prompt-builder';
import { createMockProvider } from './mock';
import type { AiProvider, GeneratedImage } from './types';

type ChatResponse = {
  choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
};

type ImageResponse = {
  data?: Array<{ b64_json?: string; url?: string }>;
};

const baseUrl = () => (process.env.OPENAI_OAUTH_BASE_URL || 'http://127.0.0.1:10531/v1').replace(/\/+$/, '');
const authHeaders = (): Record<string, string> => {
  const token = process.env.OPENAI_OAUTH_API_KEY?.trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

function timeoutMs() {
  const value = Number.parseInt(process.env.OPENAI_OAUTH_TIMEOUT_MS || '', 10);
  return Number.isFinite(value) && value > 0 ? value : 600_000;
}

async function responseJson<T>(response: Response, label: string): Promise<T> {
  const text = await response.text();
  let data: unknown = {};
  try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`${label} returned invalid JSON.`); }
  if (!response.ok) {
    const error = data && typeof data === 'object' && 'error' in data ? (data as { error?: unknown }).error : null;
    const message = error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message)
      : response.statusText;
    throw new Error(`${label}: ${message} (${response.status})`);
  }
  return data as T;
}

async function chatJson(systemPrompt: string, userPrompt: string) {
  const response = await fetch(`${baseUrl()}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      model: process.env.OPENAI_OAUTH_CHAT_MODEL || 'gpt-5.6-luna',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: 16_000,
    }),
    signal: AbortSignal.timeout(120_000),
    cache: 'no-store',
  });
  const data = await responseJson<ChatResponse>(response, 'OpenAI OAuth chat completion');
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === 'string'
    ? content
    : Array.isArray(content) ? content.map((item) => item.text || '').join('') : '';
  if (!text.trim()) throw new Error('OpenAI OAuth returned no usable text.');
  return parseModelJson(text);
}

function normalizedGeneratedBuffer(buffer: Buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { extension: 'jpg' as const, contentType: 'image/jpeg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { extension: 'png' as const, contentType: 'image/png' };
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return { extension: 'webp' as const, contentType: 'image/webp' };
  return { extension: 'png' as const, contentType: 'image/png' };
}

async function generateImage(prompt: string): Promise<GeneratedImage> {
  const response = await fetch(`${baseUrl()}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      model: process.env.OPENAI_OAUTH_IMAGE_MODEL || 'gpt-image-2',
      prompt,
      size: process.env.OPENAI_OAUTH_IMAGE_SIZE || '1024x1024',
      quality: process.env.OPENAI_OAUTH_IMAGE_QUALITY || 'low',
      n: 1,
    }),
    signal: AbortSignal.timeout(timeoutMs()),
    cache: 'no-store',
  });
  const data = await responseJson<ImageResponse>(response, 'OpenAI OAuth image generation');
  const item = data.data?.[0];
  if (!item) throw new Error('OpenAI OAuth returned no image.');

  let buffer: Buffer;
  if (item.b64_json) buffer = Buffer.from(item.b64_json, 'base64');
  else if (item.url) {
    const imageResponse = await fetch(item.url, { signal: AbortSignal.timeout(120_000), cache: 'no-store' });
    if (!imageResponse.ok) throw new Error(`Image download failed (${imageResponse.status}).`);
    buffer = Buffer.from(await imageResponse.arrayBuffer());
  } else throw new Error('OpenAI OAuth returned neither b64_json nor url.');

  const detected = normalizedGeneratedBuffer(buffer);
  return {
    buffer,
    ...detected,
    provider: 'openai-oauth-bridge',
    model: process.env.OPENAI_OAUTH_IMAGE_MODEL || 'gpt-image-2',
  };
}

export function createOpenAiOAuthProvider(): AiProvider {
  const model = process.env.OPENAI_OAUTH_IMAGE_MODEL || 'gpt-image-2';
  return {
    name: 'openai-oauth-bridge',
    model,
    chatJson,
    async parseUnstructuredSubjects(input: string) {
      const result = await chatJson(
        'You extract ordered subjects from user input. Return only JSON.',
        [
          'Extract exactly the subjects explicitly present in this text.',
          'Do not invent missing subjects. Return {"subjects":[{"position":1,"rawSubject":"...","constraints":"","variantNotes":""}]}',
          'Preserve original order and keep positions when stated.',
          input,
        ].join('\n'),
      );
      if (!result || typeof result !== 'object' || !('subjects' in result)) throw new Error('LLM subject extraction returned an invalid shape.');
      const subjects = (result as { subjects?: unknown }).subjects;
      if (!Array.isArray(subjects)) throw new Error('LLM subject extraction returned no subject array.');
      return subjects.flatMap((item): ParsedSubject[] => {
        if (!item || typeof item !== 'object') return [];
        const row = item as Record<string, unknown>;
        if (typeof row.rawSubject !== 'string' || !row.rawSubject.trim()) return [];
        return [{
          position: typeof row.position === 'number' ? row.position : undefined,
          rawSubject: row.rawSubject.trim(),
          constraints: typeof row.constraints === 'string' ? row.constraints.trim() || undefined : undefined,
          variantNotes: typeof row.variantNotes === 'string' ? row.variantNotes.trim() || undefined : undefined,
        }];
      });
    },
    async prepareSubjectPrompts(globalDirections: string, subject: ParsedSubject, variantCount: number) {
      if (process.env.KDP_PROMPT_PREPARATION_USE_LLM === 'false') return buildDeterministicPrompts(globalDirections, subject, variantCount);
      const result = await chatJson(
        'You are a senior KDP coloring-book prompt editor. Return only JSON and preserve the subject exactly.',
        promptPreparationUserPrompt(globalDirections, subject, variantCount),
      );
      if (!result || typeof result !== 'object') throw new Error('Prompt preparation returned an invalid object.');
      const row = result as Record<string, unknown>;
      const canonicalPrompt = typeof row.canonical_prompt === 'string' ? row.canonical_prompt.trim() : '';
      const variants = Array.isArray(row.variants) ? row.variants.filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).map((value) => value.trim()) : [];
      if (!canonicalPrompt || variants.length !== variantCount) throw new Error(`Prompt preparation returned ${variants.length} variants; expected ${variantCount}.`);
      const analysis = row.analysis && typeof row.analysis === 'object' ? row.analysis as Record<string, unknown> : undefined;
      return { canonicalPrompt, variants, analysis };
    },
    generateImage,
  };
}

export function createAiProvider(): AiProvider {
  return process.env.AI_PROVIDER === 'openai_oauth_bridge'
    ? createOpenAiOAuthProvider()
    : (process.env.AI_PROVIDER === 'mock' || !process.env.AI_PROVIDER)
      ? createMockProvider()
      : createOpenAiOAuthProvider();
}
