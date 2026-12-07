/**
 * Servicio de IA — Azure OpenAI (cuenta entregada por la universidad).
 *
 * Usa el endpoint "v1" de Azure OpenAI, que es compatible con la API de
 * OpenAI: POST {AZURE_OPENAI_ENDPOINT}/chat/completions con el nombre del
 * deployment en `model`. Se llama con fetch (sin SDK) para no sumar
 * dependencias y para poder mockearlo fácil en los tests, igual que el SSO.
 *
 * Variables de entorno (backend/.env, NUNCA al repo):
 *   AZURE_OPENAI_ENDPOINT    ej: https://<recurso>.openai.azure.com/openai/v1
 *   AZURE_OPENAI_API_KEY     la key del recurso
 *   AZURE_OPENAI_DEPLOYMENT  nombre del deployment (ej: gpt-5)
 *   AI_MOCK=1                (opcional) respuestas falsas, para desarrollar sin gastar cuota
 */

class AIError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'AIError';
    this.status = status;
  }
}

function config() {
  return {
    endpoint: (process.env.AZURE_OPENAI_ENDPOINT || '').replace(/\/+$/, ''),
    apiKey: process.env.AZURE_OPENAI_API_KEY,
    deployment: process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-5',
    // Las etapas grandes (decenas de endpoints o entidades) devuelven JSON
    // extenso: 5 minutos de espera y 32k tokens de salida por defecto.
    timeoutMs: Number(process.env.AZURE_OPENAI_TIMEOUT_MS) || 300000,
    maxOutputTokens: Number(process.env.AZURE_OPENAI_MAX_OUTPUT_TOKENS) || 32000,
    mock: process.env.AI_MOCK === '1',
  };
}

function isConfigured() {
  const c = config();
  return c.mock || Boolean(c.endpoint && c.apiKey);
}

function mockReply(messages, json) {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  const text = `(Respuesta simulada — AI_MOCK=1) Recibí: "${(last?.content || '').slice(0, 120)}". ¿Me cuentas un poco más?`;
  // En modo JSON no se tocan los datos de la etapa (data: null)
  return json ? JSON.stringify({ reply: text, data: null, checklist: [] }) : text;
}

/**
 * Envía una conversación al modelo y devuelve el texto de la respuesta.
 * @param {Array<{role: 'system'|'user'|'assistant', content: string}>} messages
 * @param {{maxTokens?: number, reasoningEffort?: 'minimal'|'low'|'medium'|'high', json?: boolean}} opts
 *   json: true → se pide al modelo que responda un objeto JSON (response_format json_object)
 */
async function chatOnce(messages, opts = {}) {
  const c = config();
  if (c.mock) return mockReply(messages, opts.json);

  if (!c.endpoint || !c.apiKey) {
    throw new AIError('La IA no está configurada en el servidor (faltan AZURE_OPENAI_ENDPOINT / AZURE_OPENAI_API_KEY)', 503);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), c.timeoutMs);

  let res;
  try {
    res = await fetch(`${c.endpoint}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': c.apiKey },
      body: JSON.stringify({
        model: c.deployment,
        messages,
        // gpt-5 es un modelo de razonamiento: no acepta `temperature` ni
        // `max_tokens`; usa `max_completion_tokens` (incluye los tokens de
        // razonamiento, por eso el margen es amplio).
        max_completion_tokens: opts.maxTokens || 4000,
        // solo los modelos de razonamiento (gpt-5, o1/o3/o4) aceptan reasoning_effort
        ...(/gpt-5|^o\d/i.test(c.deployment || '') ? { reasoning_effort: opts.reasoningEffort || 'low' } : {}),
        ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new AIError('La IA tardó demasiado en responder', 504);
    const why = (err.cause && (err.cause.code || err.cause.message)) || err.message;
    console.error('[IA] fallo de conexión con Azure OpenAI:', why);
    throw new AIError(`No se pudo conectar con Azure OpenAI (${why})`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body?.error?.message || '';
    } catch (_) {
      /* respuesta sin JSON */
    }
    if (res.status === 401 || res.status === 403) {
      throw new AIError('Azure OpenAI rechazó la API key (revisa AZURE_OPENAI_API_KEY)', 502);
    }
    if (res.status === 429) {
      throw new AIError('Se alcanzó el límite de uso de la IA, intenta de nuevo en un momento', 429);
    }
    throw new AIError(`Error de Azure OpenAI (${res.status}) ${detail}`.trim());
  }

  const data = await res.json();
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;

  if (!content || !content.trim()) {
    // Pasa cuando el razonamiento se come todo el presupuesto de tokens
    if (choice?.finish_reason === 'length') {
      throw new AIError('La respuesta de la IA quedó cortada (límite de tokens). Intenta de nuevo.');
    }
    throw new AIError('La IA devolvió una respuesta vacía');
  }

  return content.trim();
}

/**
 * chat() con reintentos: si la red corta la conexión (ECONNRESET, ETIMEDOUT,
 * DNS momentáneo...), reintenta hasta 2 veces antes de mostrar el error.
 */
async function chat(messages, opts = {}) {
  const maxRetries = 2;
  for (let attempt = 0; ; attempt++) {
    try {
      return await chatOnce(messages, opts);
    } catch (err) {
      const isNetwork = err instanceof AIError && /No se pudo conectar/.test(err.message);
      if (!isNetwork || attempt >= maxRetries) throw err;
      console.warn(`[IA] reintentando (${attempt + 1}/${maxRetries})…`);
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

/** Tope de tokens de salida para respuestas largas (etapas y documentos finales). */
function maxOutputTokens() {
  return config().maxOutputTokens;
}

module.exports = { chat, isConfigured, maxOutputTokens, AIError };
