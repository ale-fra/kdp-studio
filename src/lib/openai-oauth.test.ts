import assert from 'node:assert/strict';
import test from 'node:test';
import { createOpenAiOAuthProvider } from './ai/openai-oauth';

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
