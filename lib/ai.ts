import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { chainProviderNames, configuredChainProviders, runOnFreeChain } from '@/lib/ai-chain';

const gatewayApiKey = process.env.AI_GATEWAY_API_KEY || '';
const geminiApiKey = process.env.GEMINI_API_KEY || '';

// AI_MODEL and AI_FALLBACK_MODEL are the older names, still read when the AI_GATEWAY_* ones are unset.
export const AI_MODEL = process.env.AI_GATEWAY_MODEL || process.env.AI_MODEL || 'minimax/minimax-m3-free';
export const AI_FALLBACK_MODEL = process.env.AI_GATEWAY_FALLBACK_MODEL || process.env.AI_FALLBACK_MODEL || 'poolside/laguna-s-2.1-free';
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
export const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.7-flash';
export const GEMINI_EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

const GEMINI_REQUEST_TIMEOUT_MS = 60000;
const GEMINI_HEALTH_TTL_MS = 5 * 60_000;
// Used when a 429 doesn't say how long to wait.
const GEMINI_QUOTA_DEFAULT_BACKOFF_MS = 60_000;


type GeminiAvailability = {
  status: 'available' | 'degraded' | 'offline';
  model: string;
  fallback_model: string;
  checked_at: string;
  error?: string;
};

let geminiHealthCache: { expiresAt: number; value: GeminiAvailability } | null = null;

// Per server instance: a model that answered 429 is skipped until Google's retryDelay has passed,
// so requests that are certain to fail don't spend time (or the next day's quota) on Gemini.
const geminiQuotaResetAt = new Map<string, number>();

function quotaBackoffMs(error: unknown) {
  const status = isRecord(error) ? error.status : undefined;
  const message = error instanceof Error ? error.message : '';
  if (status !== 429 && !message.includes('RESOURCE_EXHAUSTED')) return 0;
  const retryDelay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message);
  return retryDelay ? Math.ceil(Number(retryDelay[1]) * 1000) : GEMINI_QUOTA_DEFAULT_BACKOFF_MS;
}

function noteGeminiQuota(model: string, error: unknown) {
  const backoff = quotaBackoffMs(error);
  if (!backoff) return;
  geminiQuotaResetAt.set(model, Date.now() + backoff);
  geminiHealthCache = null;
}

function geminiQuotaResetsAt(model: string) {
  const until = geminiQuotaResetAt.get(model);
  return until !== undefined && until > Date.now() ? until : null;
}

export function isAiGatewayConfigured() { return gatewayApiKey.length > 20 && !gatewayApiKey.toLowerCase().includes('your-gateway'); }
export function isGeminiConfigured() { return geminiApiKey.length > 20 && !geminiApiKey.toLowerCase().includes('your-gemini'); }
export function isGeminiEmbeddingConfigured() { return isGeminiConfigured(); }

function geminiClient() {
  if (!isGeminiConfigured()) throw new Error('GEMINI_API_KEY is not configured');
  return new GoogleGenAI({ apiKey: geminiApiKey, httpOptions: { apiVersion: 'v1', timeout: GEMINI_REQUEST_TIMEOUT_MS } });
}

export async function checkGeminiAvailability(): Promise<GeminiAvailability> {
  const now = Date.now();
  if (geminiHealthCache && geminiHealthCache.expiresAt > now) return geminiHealthCache.value;

  if (!isGeminiConfigured()) {
    const value: GeminiAvailability = { status: 'offline', model: GEMINI_MODEL, fallback_model: GEMINI_FALLBACK_MODEL, checked_at: new Date().toISOString(), error: 'Provider not configured' };
    geminiHealthCache = { expiresAt: now + GEMINI_HEALTH_TTL_MS, value };
    return value;
  }

  // A model lookup checks the key and model without spending generation quota (20 requests a day
  // per model on the free tier). Quota exhaustion is known from real requests that answered 429.
  const ai = geminiClient();
  const probe = async (model: string) => {
    const resetsAt = geminiQuotaResetsAt(model);
    if (resetsAt) return `${model}: quota exhausted until ${new Date(resetsAt).toISOString()}`;
    try { await ai.models.get({ model }); return ''; }
    catch (error: unknown) { return `${model}: ${error instanceof Error ? error.message : 'model lookup failed'}`; }
  };

  let primaryError = await probe(GEMINI_MODEL);
  if (!primaryError) {
    const value: GeminiAvailability = { status: 'available', model: GEMINI_MODEL, fallback_model: GEMINI_FALLBACK_MODEL, checked_at: new Date().toISOString() };
    geminiHealthCache = { expiresAt: now + GEMINI_HEALTH_TTL_MS, value };
    return value;
  }

  if (GEMINI_FALLBACK_MODEL && GEMINI_FALLBACK_MODEL !== GEMINI_MODEL) {
    const fallbackError = await probe(GEMINI_FALLBACK_MODEL);
    if (!fallbackError) {
      console.warn(`[ai] Gemini health: ${GEMINI_MODEL} unavailable, ${GEMINI_FALLBACK_MODEL} usable.`, primaryError);
      const value: GeminiAvailability = { status: 'degraded', model: GEMINI_MODEL, fallback_model: GEMINI_FALLBACK_MODEL, checked_at: new Date().toISOString(), error: primaryError };
      geminiHealthCache = { expiresAt: now + GEMINI_HEALTH_TTL_MS, value };
      return value;
    }
    primaryError = `${primaryError}; ${fallbackError}`;
  }

  console.warn(`[ai] Gemini health: ${GEMINI_MODEL} and ${GEMINI_FALLBACK_MODEL} both unavailable.`, primaryError);
  const value: GeminiAvailability = { status: 'offline', model: GEMINI_MODEL, fallback_model: GEMINI_FALLBACK_MODEL, checked_at: new Date().toISOString(), error: primaryError };
  geminiHealthCache = { expiresAt: now + GEMINI_HEALTH_TTL_MS, value };
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }
function shouldFallbackModel(error: unknown) {
  const candidate = isRecord(error) ? error : {};
  const status = typeof candidate.status === 'number' || typeof candidate.status === 'string' ? candidate.status : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  const raw = `${status} ${message}`.toLowerCase();
  return raw.includes('400') || raw.includes('404') || raw.includes('429') || raw.includes('500') || raw.includes('502') || raw.includes('503') || raw.includes('504') || raw.includes('unavailable') || raw.includes('high demand') || raw.includes('overloaded') || raw.includes('rate limit') || raw.includes('timeout') || raw.includes('deadline');
}

async function withGeminiFallback<T>(operation: (model: string) => Promise<T>): Promise<T> {
  const models = (GEMINI_MODEL === GEMINI_FALLBACK_MODEL ? [GEMINI_MODEL] : [GEMINI_MODEL, GEMINI_FALLBACK_MODEL]).filter((model) => !geminiQuotaResetsAt(model));
  if (!models.length) throw new Error(`Gemini quota exhausted for ${GEMINI_MODEL} and ${GEMINI_FALLBACK_MODEL}`);
  for (const [index, model] of models.entries()) {
    try { return await operation(model); }
    catch (error) {
      noteGeminiQuota(model, error);
      const next = models[index + 1];
      if (!next || !shouldFallbackModel(error)) throw error;
      console.warn(`Gemini model ${model} unavailable; retrying with ${next}.`);
    }
  }
  throw new Error('Gemini request failed');
}

function parseJsonResponse<T>(text: string): T {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('AI provider returned an empty response');
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(unfenced) as T; } catch { const start = unfenced.indexOf('{'); const end = unfenced.lastIndexOf('}'); if (start >= 0 && end > start) return JSON.parse(unfenced.slice(start, end + 1)) as T; throw new Error('AI provider returned invalid JSON'); }
}

function schemaForGemini(schema: Record<string, unknown>) { return schema as any; }

async function generateGeminiJsonInternal<T>(input: string, schema: Record<string, unknown>): Promise<T> {
  const ai = geminiClient();
  const schemaText = JSON.stringify(schema);
  return withGeminiFallback(async model => {
    const response = await ai.models.generateContent({ model, contents: `${input}\n\nReturn ONLY valid JSON matching this schema. Do not wrap it in markdown.\nSCHEMA:\n${schemaText}`, config: { responseMimeType: 'application/json', responseSchema: schemaForGemini(schema), thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } } });
    return parseJsonResponse<T>(response.text || '');
  });
}

/** True when at least one AI provider (Gemini or a free chain provider) has a key. */
export function isAnyAiConfigured() { return isGeminiConfigured() || configuredChainProviders().length > 0; }

/** Names of the configured providers, in the order they are tried. */
export function aiProviderOrder() { return [...(isGeminiConfigured() ? ['Google Gemini'] : []), ...chainProviderNames()]; }

/**
 * Structured JSON generation. Tries Gemini first. Only when `allowFreeProviders` is set does it
 * fall back to the free providers in lib/ai-chain.ts, which may train on prompts: set it only for
 * prompts with no learner-written text (e.g. practice questions), never for chat or answers.
 */
export async function generateJson<T>(input: string, schema: Record<string, unknown>, { allowFreeProviders = false } = {}): Promise<T> {
  const failures: string[] = [];
  if (isGeminiConfigured()) {
    try { return await generateGeminiJsonInternal<T>(input, schema); }
    catch (error) { failures.push(`Gemini: ${error instanceof Error ? error.message : String(error)}`); console.warn(allowFreeProviders ? '[ai] Gemini failed; trying free providers.' : '[ai] Gemini failed.', error); }
  }
  if (allowFreeProviders && configuredChainProviders().length) {
    const schemaText = JSON.stringify(schema);
    try {
      const { value } = await runOnFreeChain<T>(
        'You are a reliable educational AI for South African learners. Follow the requested JSON schema exactly.',
        `${input}\n\nReturn ONLY valid JSON matching this schema. Do not wrap it in markdown.\nSCHEMA:\n${schemaText}`,
        (text) => parseJsonResponse<T>(text),
      );
      return value;
    } catch (error) { failures.push(error instanceof Error ? error.message : String(error)); }
  }
  if (!failures.length) throw new Error('No AI provider is configured');
  throw new Error(failures.join(' | '));
}

export async function generateMultimodalJson<T>(prompt: string, fileData: string, mimeType: string, schema: Record<string, unknown>): Promise<T> {
  const ai = geminiClient();
  const schemaText = JSON.stringify(schema);
  return withGeminiFallback(async model => {
    const response = await ai.models.generateContent({ model, contents: [{ text: `${prompt}\n\nReturn ONLY valid JSON matching this schema. Do not wrap it in markdown.\nSCHEMA:\n${schemaText}` }, { inlineData: { data: fileData, mimeType } }], config: { responseMimeType: 'application/json', responseSchema: schemaForGemini(schema), thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } } });
    return parseJsonResponse<T>(response.text || '');
  });
}

export async function generateUploadedFileJson<T>(prompt: string, filePath: string, mimeType: string, schema: Record<string, unknown>): Promise<T> {
  const { promises: fs } = await import('node:fs');
  const data = (await fs.readFile(filePath)).toString('base64');
  return generateMultimodalJson(prompt, data, mimeType, schema);
}

export async function embedText(text: string, title?: string) {
  const ai = geminiClient();
  const result = await ai.models.embedContent({ model: GEMINI_EMBEDDING_MODEL, contents: text, config: { taskType: 'RETRIEVAL_DOCUMENT', title, outputDimensionality: 768, autoTruncate: true } as any });
  const values = result.embeddings?.[0]?.values;
  if (!values || values.length !== 768) throw new Error(`Gemini embedding returned ${values?.length ?? 0} dimensions; expected 768`);
  return values;
}

export async function embedQuery(text: string) {
  const ai = geminiClient();
  const result = await ai.models.embedContent({ model: GEMINI_EMBEDDING_MODEL, contents: text, config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768, autoTruncate: true } as any });
  const values = result.embeddings?.[0]?.values;
  if (!values || values.length !== 768) throw new Error('Gemini query embedding failed');
  return values;
}

export const reportSchema = { type: 'object', properties: {
  student_name: { type: ['string', 'null'] }, school_name: { type: ['string', 'null'] }, grade: { type: ['integer', 'null'] }, term: { type: ['string', 'null'] }, overall_summary: { type: 'string' }, overall_average: { type: ['number', 'null'] }, subjects_passed: { type: ['integer', 'null'] }, subjects_failed: { type: ['integer', 'null'] },
  subjects: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, percentage: { type: ['number', 'null'] }, comment: { type: ['string', 'null'] }, weak_topics: { type: 'array', items: { type: 'string' } }, strong_topics: { type: 'array', items: { type: 'string' } } }, required: ['name', 'percentage', 'comment', 'weak_topics', 'strong_topics'] } },
  teacher_comments: { type: 'array', items: { type: 'string' } }, overall_recommendations: { type: 'array', items: { type: 'string' } },
}, required: ['student_name', 'school_name', 'grade', 'term', 'overall_summary', 'overall_average', 'subjects_passed', 'subjects_failed', 'subjects', 'teacher_comments', 'overall_recommendations'] };

export const reportExtractionSchema = { type: 'object', properties: { learner_name: { type: ['string', 'null'] }, school_name: { type: ['string', 'null'] }, grade: { type: ['integer', 'null'] }, term: { type: ['string', 'null'] }, results: { type: 'array', items: { type: 'object', properties: { subject_original: { type: 'string' }, mark: { type: ['number', 'null'] }, mark_type: { type: 'string' }, mark_denominator: { type: ['number', 'null'] }, level: { type: ['string', 'null'] }, source_text: { type: ['string', 'null'] }, confidence: { type: 'number' } }, required: ['subject_original', 'mark', 'mark_type', 'mark_denominator', 'level', 'source_text', 'confidence'] } }, extraction_warnings: { type: 'array', items: { type: 'string' } } }, required: ['learner_name', 'school_name', 'grade', 'term', 'results', 'extraction_warnings'] };

export const quizSchema = { type: 'object', properties: { questions: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'object', properties: { question_text: { type: 'string' }, options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['label', 'text'] } }, correct_answer: { type: 'string' }, explanation: { type: 'string' }, steps: { type: 'array', items: { type: 'string' } }, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] } }, required: ['question_text', 'options', 'correct_answer', 'explanation', 'steps', 'difficulty'] } } }, required: ['questions'] };
