import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { AI_FALLBACK_MODEL, AI_MODEL, GEMINI_EMBEDDING_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_MODEL, checkGeminiAvailability, isAiGatewayConfigured, isGeminiConfigured, isGeminiEmbeddingConfigured } from '@/lib/ai';

export const runtime = 'nodejs';

function isOperator(request: NextRequest) {
  const secret = process.env.ANALYSIS_WORKER_SECRET || process.env.CRON_SECRET;
  const supplied = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!secret || !supplied) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  const geminiConfigured = isGeminiConfigured();
  const embeddingsEnabled = process.env.AI_USE_GEMINI_EMBEDDINGS === 'true' && isGeminiEmbeddingConfigured();
  const availability = await checkGeminiAvailability();

  // The public status dot only needs the coarse status. Provider and model
  // configuration is for operators holding the worker secret.
  if (!isOperator(request)) {
    return NextResponse.json({ ok: availability.status !== 'offline', status: availability.status }, { headers: { 'Cache-Control': 'no-store' } });
  }

  return NextResponse.json({
    ok: availability.status !== 'offline',
    status: availability.status,
    provider: geminiConfigured ? 'gemini' : isAiGatewayConfigured() ? 'vercel-ai-gateway' : 'none',
    gemini: {
      configured: geminiConfigured,
      model: GEMINI_MODEL,
      fallback_model: GEMINI_FALLBACK_MODEL,
      availability,
    },
    gateway: {
      configured: isAiGatewayConfigured(),
      model: AI_MODEL,
      fallback_model: AI_FALLBACK_MODEL,
    },
    embedding_model: GEMINI_EMBEDDING_MODEL,
    embeddings_enabled: embeddingsEnabled,
    rag: true,
    retrieval_mode: embeddingsEnabled ? 'semantic' : 'lexical',
    embedding_dimensions: 768,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
