import assert from 'node:assert/strict';
import test from 'node:test';
import { createOpenAiOAuthProvider } from './ai/openai-oauth';

test('sends each selected model and pinned quality in concurrent image requests', async (t) => {
  const originalBaseUrl = process.env.OPENAI_BASE_URL;
  const originalModel = process.env.OPENAI_OAUTH_IMAGE_MODEL;
  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2.5-flare';
  const requests: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('image').toString('base64') }] }));
  });
  try {
    const models = ['gpt-image-2', 'gpt-image-2.5-flare'];
    const providers = models.map((model) => createOpenAiOAuthProvider({ model, quality: 'medium' }));
    process.env.OPENAI_OAUTH_IMAGE_MODEL = 'different-later-default';
    const images = await Promise.all(providers.map((provider) => provider.generateImage('Same complete prompt')));
    assert.deepEqual(requests.map((request) => request.model), models);
    assert.deepEqual(images.map((image) => image.model), models);
    assert.ok(requests.every((request) => request.prompt === 'Same complete prompt' && request.quality === 'medium' && request.n === 1));
  } finally {
    if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = originalBaseUrl;
    if (originalModel === undefined) delete process.env.OPENAI_OAUTH_IMAGE_MODEL;
    else process.env.OPENAI_OAUTH_IMAGE_MODEL = originalModel;
  }
});

test('forwards reasoning effort to chat but not image generation', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnvironment = {
    localBaseUrl: process.env.OPENAI_BASE_URL,
    legacyBaseUrl: process.env.OPENAI_OAUTH_BASE_URL,
    reasoningEffort: process.env.OPENAI_OAUTH_REASONING_EFFORT,
    imageModel: process.env.OPENAI_OAUTH_IMAGE_MODEL,
    imageQuality: process.env.OPENAI_OAUTH_IMAGE_QUALITY,
    imageSize: process.env.OPENAI_OAUTH_IMAGE_SIZE,
  };
  let chatBody: Record<string, unknown> | undefined;
  let imageBody: Record<string, unknown> | undefined;
  const requestedUrls: string[] = [];

  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  process.env.OPENAI_OAUTH_BASE_URL = 'http://oauth.test/v1';
  process.env.OPENAI_OAUTH_REASONING_EFFORT = 'medium';
  process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2';
  process.env.OPENAI_OAUTH_IMAGE_QUALITY = 'low';
  process.env.OPENAI_OAUTH_IMAGE_SIZE = '1024x1024';
  globalThis.fetch = async (input, init) => {
    requestedUrls.push(String(input));
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (String(input).endsWith('/chat/completions')) {
      chatBody = body;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
    }
    imageBody = body;
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('fake-image').toString('base64') }] }), { status: 200 });
  };

  try {
    const provider = createOpenAiOAuthProvider();
    await provider.chatJson('system', 'user');
    await provider.generateImage('image prompt');

    assert.equal(chatBody?.reasoning_effort, 'medium');
    assert.equal(chatBody?.model, 'gpt-5.6-luna');
    assert.equal(imageBody?.model, 'gpt-image-2');
    assert.equal(imageBody?.quality, 'low');
    assert.equal(imageBody?.reasoning_effort, undefined);
    assert.deepEqual(requestedUrls, [
      'http://local-service.test/v1/chat/completions',
      'http://local-service.test/v1/images/generations',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries({
      OPENAI_BASE_URL: originalEnvironment.localBaseUrl,
      OPENAI_OAUTH_BASE_URL: originalEnvironment.legacyBaseUrl,
      OPENAI_OAUTH_REASONING_EFFORT: originalEnvironment.reasoningEffort,
      OPENAI_OAUTH_IMAGE_MODEL: originalEnvironment.imageModel,
      OPENAI_OAUTH_IMAGE_QUALITY: originalEnvironment.imageQuality,
      OPENAI_OAUTH_IMAGE_SIZE: originalEnvironment.imageSize,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('sends cover reference images inline through Responses and parses cover contracts', async (t) => {
  const originalBaseUrl = process.env.OPENAI_BASE_URL;
  const originalStyleFlag = process.env.KDP_COVER_STYLE_USE_LLM;
  const originalPromptFlag = process.env.KDP_COVER_PROMPT_USE_LLM;
  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  delete process.env.KDP_COVER_STYLE_USE_LLM;
  delete process.env.KDP_COVER_PROMPT_USE_LLM;
  const requests: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
    requests.push(request);
    if (String(input).endsWith('/responses')) {
      return new Response(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ style_prompt: 'Soft pastel covers with rounded typography.' }) }] }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ prompt: 'Use case: ads-marketing\nSubject: one boot.' }) } }] }), { status: 200 });
  });

  try {
    const provider = createOpenAiOAuthProvider();
    const style = await provider.analyzeCoverStyle({
      brandName: 'Winter line',
      brandDescription: 'Pastel senior covers.',
      references: [{ dataUrl: 'data:image/jpeg;base64,ZmFrZQ==', label: 'reference.png' }],
    });
    const prompt = await provider.prepareCoverPrompt({
      coverStylePrompt: style,
      bookTitle: 'Winter Boots',
      coverSubject: 'a pair of winter boots',
      coverWidth: 8.5,
      coverHeight: 11,
      coverUnit: 'in',
      safeMarginTop: 0.3,
      safeMarginRight: 0.3,
      safeMarginBottom: 0.3,
      safeMarginLeft: 0.3,
      safeMarginUnit: 'cm',
    });

    const firstUserMessage = (requests[0].input as Array<Record<string, unknown>>)[0];
    const content = firstUserMessage.content as Array<Record<string, unknown>>;
    assert.equal(content[0].type, 'input_text');
    assert.equal(content[1].type, 'input_image');
    assert.equal(content[1].detail, 'high');
    assert.equal(content[1].image_url, 'data:image/jpeg;base64,ZmFrZQ==');
    assert.equal(requests[0].stream, false);
    assert.match(style, /Soft pastel covers/);
    assert.match(prompt, /Use case: ads-marketing/);
  } finally {
    if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = originalBaseUrl;
    for (const [name, value] of Object.entries({ KDP_COVER_STYLE_USE_LLM: originalStyleFlag, KDP_COVER_PROMPT_USE_LLM: originalPromptFlag })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('sends cover edits as multipart to /images/edits', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnvironment = {
    localBaseUrl: process.env.OPENAI_BASE_URL,
    imageModel: process.env.OPENAI_OAUTH_IMAGE_MODEL,
    imageQuality: process.env.OPENAI_OAUTH_IMAGE_QUALITY,
    imageSize: process.env.OPENAI_OAUTH_IMAGE_SIZE,
  };
  process.env.OPENAI_BASE_URL = 'http://local-service.test/v1';
  process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2';
  process.env.OPENAI_OAUTH_IMAGE_QUALITY = 'low';
  process.env.OPENAI_OAUTH_IMAGE_SIZE = '1024x1536';
  let requestedUrl = '';
  let body: unknown = null;
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    body = init?.body ?? null;
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('cover-png').toString('base64') }] }), { status: 200 });
  };
  try {
    const provider = createOpenAiOAuthProvider({ model: 'gpt-image-2', quality: 'low' });
    const image = await provider.editImage({
      prompt: 'Restyle the attached drawing into a cover.',
      image: { buffer: Buffer.from('svg-bytes'), contentType: 'image/png', filename: 'subject.png' },
    });
    assert.equal(requestedUrl, 'http://local-service.test/v1/images/edits');
    assert.equal(typeof FormData !== 'undefined' && body instanceof FormData, true);
    const form = body as FormData;
    assert.equal(form.get('prompt'), 'Restyle the attached drawing into a cover.');
    assert.equal(form.get('model'), 'gpt-image-2');
    assert.equal(form.get('n'), '1');
    assert.equal(image.contentType, 'image/png');
    assert.equal(image.provider, 'openai-oauth-bridge');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries({
      OPENAI_BASE_URL: originalEnvironment.localBaseUrl,
      OPENAI_OAUTH_IMAGE_MODEL: originalEnvironment.imageModel,
      OPENAI_OAUTH_IMAGE_QUALITY: originalEnvironment.imageQuality,
      OPENAI_OAUTH_IMAGE_SIZE: originalEnvironment.imageSize,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
