/**
 * Free AI provider chain (server only).
 *
 * Every provider here exposes an OpenAI-compatible /chat/completions API and has a free
 * tier. Fundza tries them in order and moves on when one is rate-limited, out of free
 * quota, down, or no longer offers its model. Gemini (lib/ai.ts) is tried before these.
 *
 * Free model rosters change often, so each provider has a default model that can be
 * overridden by env, and when a model disappears Fundza asks the provider which models it
 * offers now and picks the best match from a preference list.
 *
 * PRIVACY: free tiers may use prompts to improve the provider's models. Only send content
 * that contains no learner personal information (e.g. subject + topic for practice
 * questions). School reports must NOT go through this chain.
 */

export type ChainProviderId = 'groq' | 'openrouter' | 'cerebras' | 'gateway';

type ProviderConfig = {
  id: ChainProviderId;
  name: string;
  keyEnv: string;
  baseUrl: string;
  modelEnv: string;
  /** Older name for the model variable, still read when `modelEnv` is unset. */
  legacyModelEnv?: string;
  defaultModel: string;
  /** Regexes tried in order against the provider's live model list when the default is gone. */
  prefer: RegExp[];
  /** Only accept models whose id matches (e.g. OpenRouter ":free" models). */
  allow?: RegExp;
  extraHeaders?: Record<string, string>;
};

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'groq', name: 'Groq', keyEnv: 'GROQ_API_KEY', baseUrl: 'https://api.groq.com/openai/v1',
    modelEnv: 'GROQ_MODEL', defaultModel: 'openai/gpt-oss-120b',
    prefer: [/gpt-oss-120b/, /qwen.*32b/i, /gpt-oss/, /llama.*70b/i, /qwen/i],
  },
  {
    id: 'openrouter', name: 'OpenRouter (free models)', keyEnv: 'OPENROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1',
    modelEnv: 'OPENROUTER_MODEL', defaultModel: 'openai/gpt-oss-120b:free',
    prefer: [/gpt-oss-120b:free/, /deepseek.*:free/i, /qwen.*:free/i, /llama.*70b.*:free/i, /:free$/],
    allow: /:free$/,
    extraHeaders: { 'HTTP-Referer': 'https://fundza.jaykimsly.co.za', 'X-Title': 'Fundza' },
  },
  {
    id: 'cerebras', name: 'Cerebras', keyEnv: 'CEREBRAS_API_KEY', baseUrl: 'https://api.cerebras.ai/v1',
    modelEnv: 'CEREBRAS_MODEL', defaultModel: 'gpt-oss-120b',
    prefer: [/gpt-oss-120b/, /qwen/i, /llama.*70b/i, /llama/i],
  },
  {
    id: 'gateway', name: 'Vercel AI Gateway', keyEnv: 'AI_GATEWAY_API_KEY', baseUrl: (process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1').replace(/\/$/, ''),
    modelEnv: 'AI_GATEWAY_MODEL', legacyModelEnv: 'AI_MODEL', defaultModel: 'minimax/minimax-m3-free',
    prefer: [/-free$/, /free/i],
  },
];

const REQUEST_TIMEOUT_MS = 45_000;
const MODEL_LIST_TTL_MS = 60 * 60 * 1000;
const COOLDOWN_MS = 60_000;

const key = (p: ProviderConfig) => (process.env[p.keyEnv] || '').trim();
const isUsableKey = (value: string) => value.length > 20 && !/your[-_]/i.test(value);

/** Remembered model per provider after discovery, and providers resting after a rate limit. */
const chosenModel = new Map<ChainProviderId, string>();
const cooldownUntil = new Map<ChainProviderId, number>();
const modelListCache = new Map<ChainProviderId, { at: number; ids: string[] }>();

export function configuredChainProviders() {
  const order = (process.env.AI_PROVIDER_ORDER || '').split(',').map((s) => s.trim()).filter(Boolean);
  const list = PROVIDERS.filter((p) => isUsableKey(key(p)));
  if (!order.length) return list;
  return [...list].sort((a, b) => (order.indexOf(a.id) === -1 ? 99 : order.indexOf(a.id)) - (order.indexOf(b.id) === -1 ? 99 : order.indexOf(b.id)));
}

export function chainProviderNames() {
  return configuredChainProviders().map((p) => p.name);
}

type ChatError = Error & { status?: number; modelMissing?: boolean };

function classify(status: number, message: string): ChatError {
  const error: ChatError = new Error(message);
  error.status = status;
  const m = message.toLowerCase();
  error.modelMissing = status === 404 || (status === 400 && (m.includes('model') && (m.includes('not found') || m.includes('does not exist') || m.includes('decommissioned') || m.includes('not available') || m.includes('invalid model'))));
  return error;
}

async function listModels(p: ProviderConfig): Promise<string[]> {
  const cached = modelListCache.get(p.id);
  if (cached && Date.now() - cached.at < MODEL_LIST_TTL_MS) return cached.ids;
  const response = await fetch(`${p.baseUrl}/models`, { headers: { Authorization: `Bearer ${key(p)}` }, cache: 'no-store' });
  if (!response.ok) return [];
  const body = (await response.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
  const ids = (body?.data || []).map((m) => m.id).filter((id): id is string => typeof id === 'string').filter((id) => (p.allow ? p.allow.test(id) : true));
  modelListCache.set(p.id, { at: Date.now(), ids });
  return ids;
}

async function pickReplacementModel(p: ProviderConfig, failed: string) {
  const ids = (await listModels(p)).filter((id) => id !== failed);
  for (const pattern of p.prefer) {
    const match = ids.find((id) => pattern.test(id));
    if (match) return match;
  }
  return ids[0] || null;
}

async function chat(p: ProviderConfig, model: string, system: string, user: string, json: boolean): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${p.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key(p)}`, 'Content-Type': 'application/json', ...(p.extraHeaders || {}) },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.4,
        max_tokens: 6000,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
      cache: 'no-store',
      signal: controller.signal,
    });
    const raw = await response.text();
    let payload: { error?: { message?: unknown }; choices?: Array<{ message?: { content?: unknown } }> } | null = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
    if (!response.ok) {
      const message = typeof payload?.error?.message === 'string' ? payload.error.message : `${p.name} request failed (${response.status})`;
      throw classify(response.status, message);
    }
    const text = payload?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw classify(502, `${p.name} returned an empty response`);
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs one prompt through the free providers in order and returns the first good answer.
 * `parse` validates the text (e.g. JSON.parse); a parse failure also moves to the next provider.
 */
export async function runOnFreeChain<T>(system: string, user: string, parse: (text: string) => T, options: { json?: boolean } = {}): Promise<{ value: T; provider: string; model: string }> {
  const providers = configuredChainProviders();
  if (!providers.length) throw new Error('No free AI provider is configured');
  const failures: string[] = [];

  for (const p of providers) {
    if ((cooldownUntil.get(p.id) || 0) > Date.now()) { failures.push(`${p.name}: resting after a rate limit`); continue; }
    let model = chosenModel.get(p.id) || process.env[p.modelEnv] || (p.legacyModelEnv && process.env[p.legacyModelEnv]) || p.defaultModel;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const text = await chat(p, model, system, user, options.json ?? true);
        const value = parse(text);
        chosenModel.set(p.id, model);
        return { value, provider: p.name, model };
      } catch (error) {
        const e = error as ChatError;
        if (e.modelMissing && attempt === 0) {
          const replacement = await pickReplacementModel(p, model).catch(() => null);
          if (replacement) { console.warn(`[ai-chain] ${p.name} model ${model} unavailable; switching to ${replacement}`); model = replacement; continue; }
        }
        if (e.status === 429) cooldownUntil.set(p.id, Date.now() + COOLDOWN_MS);
        failures.push(`${p.name}: ${e.message}`);
        console.warn(`[ai-chain] ${p.name} (${model}) failed: ${e.message}`);
        break;
      }
    }
  }
  throw new Error(`All free AI providers failed. ${failures.join(' | ')}`);
}
