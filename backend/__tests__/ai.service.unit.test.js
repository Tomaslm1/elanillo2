// Servicio de IA (Azure OpenAI): se mockea fetch, no se llama a Azure.
const ORIGINAL_ENV = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...ORIGINAL_ENV,
    AZURE_OPENAI_ENDPOINT: 'https://ejemplo.openai.azure.com/openai/v1/',
    AZURE_OPENAI_API_KEY: 'key-de-prueba',
    AZURE_OPENAI_DEPLOYMENT: 'gpt-5',
    AI_MOCK: '',
  };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
  jest.restoreAllMocks();
});

const okResponse = (content, finish = 'stop') => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { content }, finish_reason: finish }] }),
});

describe('Servicio de IA — Azure OpenAI', () => {
  test('llama a /chat/completions con api-key, deployment y JSON mode', async () => {
    const ai = require('../services/ai');
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue(okResponse('  Santiago  '));
    const out = await ai.chat([{ role: 'user', content: 'Capital de Chile?' }], { json: true });

    expect(out).toBe('Santiago');
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('https://ejemplo.openai.azure.com/openai/v1/chat/completions');
    expect(init.headers['api-key']).toBe('key-de-prueba');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('gpt-5');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_completion_tokens).toBeGreaterThan(0);
    expect(body.temperature).toBeUndefined(); // gpt-5 no lo acepta
  });

  test('sin configuración responde error 503', async () => {
    process.env.AZURE_OPENAI_API_KEY = '';
    const ai = require('../services/ai');
    await expect(ai.chat([])).rejects.toMatchObject({ status: 503 });
    expect(ai.isConfigured()).toBe(false);
  });

  test('key rechazada (401) → AIError 502 con mensaje claro', async () => {
    const ai = require('../services/ai');
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) });
    await expect(ai.chat([])).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/API key/) });
  });

  test('límite de uso (429) → AIError 429', async () => {
    const ai = require('../services/ai');
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 429, json: async () => ({}) });
    await expect(ai.chat([])).rejects.toMatchObject({ status: 429 });
  });

  test('servicio caído o sin red → AIError 502 (el sistema no se cae)', async () => {
    const ai = require('../services/ai');
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(ai.chat([])).rejects.toMatchObject({ status: 502 });
  });

  test('timeout → AIError 504', async () => {
    process.env.AZURE_OPENAI_TIMEOUT_MS = '20';
    const ai = require('../services/ai');
    jest.spyOn(global, 'fetch').mockImplementation(
      (url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        })
    );
    await expect(ai.chat([])).rejects.toMatchObject({ status: 504 });
  });

  test('respuesta vacía por límite de tokens → error claro', async () => {
    const ai = require('../services/ai');
    jest.spyOn(global, 'fetch').mockResolvedValue(okResponse('', 'length'));
    await expect(ai.chat([])).rejects.toThrow(/cortada/);
  });

  test('AI_MOCK=1 responde sin llamar a Azure', async () => {
    process.env.AI_MOCK = '1';
    const ai = require('../services/ai');
    const spy = jest.spyOn(global, 'fetch');
    const out = JSON.parse(await ai.chat([{ role: 'user', content: 'hola' }], { json: true }));
    expect(out.reply).toMatch(/simulada/);
    expect(spy).not.toHaveBeenCalled();
  });
});
