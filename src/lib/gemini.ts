import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

export type SummaryLanguage = 'en' | 'ne';

export interface SummaryDefinition {
  term: string;
  definition: string;
}

export interface GeneratedStudySummary {
  overview: string;
  keyPoints: string[];
  definitions: SummaryDefinition[];
  examTopics: string[];
  modelUsed: string;
  usedFallback: boolean;
}

const PRIMARY_MODEL = 'gemini-helium';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const MODEL_CANDIDATES = [PRIMARY_MODEL, FALLBACK_MODEL] as const;

const SUMMARY_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    overview: {
      type: 'string',
      description: 'A clear 2 to 3 sentence overview of what the study notes cover.',
    },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
      description: '5 to 8 concise key bullet points capturing the core concepts and facts.',
    },
    definitions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string', description: 'Important concept, term, or formula name.' },
          definition: { type: 'string', description: 'Short, student-friendly explanation.' },
        },
        required: ['term', 'definition'],
      },
      description: 'Up to 8 important terms and their definitions found in the notes.',
    },
    examTopics: {
      type: 'array',
      items: { type: 'string' },
      description: '4 to 7 likely exam questions, topics, or high-yield revision areas.',
    },
  },
  required: ['overview', 'keyPoints', 'definitions', 'examTopics'],
} as const;

const summaryPayloadSchema = z.object({
  overview: z.string().trim().min(1),
  keyPoints: z.array(z.string().trim().min(1)).max(15).default([]),
  definitions: z
    .array(
      z.object({
        term: z.string().trim().min(1),
        definition: z.string().trim().min(1),
      })
    )
    .max(15)
    .default([]),
  examTopics: z.array(z.string().trim().min(1)).max(15).default([]),
});

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim() ?? '';
  if (!apiKey) {
    throw new GeminiSummaryError(
      'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets (or Vercel Environment Variables).',
      503,
      'missing_api_key'
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export class GeminiSummaryError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'GeminiSummaryError';
    this.status = status;
    this.code = code;
  }
}

function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as { status?: unknown; code?: unknown; cause?: unknown };
  if (typeof record.status === 'number') return record.status;
  if (typeof record.code === 'number') return record.code;
  if (record.cause && typeof record.cause === 'object') {
    const nested = record.cause as { status?: unknown; code?: unknown };
    if (typeof nested.status === 'number') return nested.status;
    if (typeof nested.code === 'number') return nested.code;
  }
  return null;
}

function isAuthOrKeyError(error: unknown): boolean {
  const status = getErrorStatus(error);
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied') ||
    msg.includes('unauthenticated')
  );
}

function isRetryableWithFallback(error: unknown): boolean {
  if (isAuthOrKeyError(error)) return false;
  const status = getErrorStatus(error);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('timeout') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('temporarily') ||
    msg.includes('busy') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

export function extractPlainTextFromHtml(rawHtml: string, maxChars = 60_000): string {
  const bodyCandidate =
    rawHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? rawHtml;
  const cleaned = bodyCandidate
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article|blockquote|pre)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();

  return cleaned.slice(0, maxChars);
}

function buildSystemInstruction(language: SummaryLanguage): string {
  const mathRule =
    'MATH FORMATTING RULE: Never use LaTeX delimiters ($, $$, \\( \\), \\[ \\]) and never output raw LaTeX commands (like \\frac, \\eta, \\cdot, \\Omega, \\sqrt, \\text) or spelled-out Greek words inside formulas (never write "eta", "alpha", "omega", "theta" in equations). Instead write clean textbook formulas using real Unicode symbols (η, α, β, γ, δ, Δ, θ, λ, μ, π, ρ, σ, Σ, φ, ω, Ω, √, ×, ·, ÷, ±, ≈, ≠, ≤, ≥, ∞, →, ², ³). Example: write "r_d = η·V_T / I_D" or "P = V² / R", never "$r_d = \\frac{\\eta V_T}{I_D}$" and never "r_d = eta V_T / I_D".';

  if (language === 'ne') {
    return [
      'You are an academic study assistant helping students prepare for exams.',
      'Write ALL explanations, overview, keyPoints, definitions, and examTopics in clear, natural Nepali (Devanagari script) that is easy for a college student to understand.',
      'Keep technical terms, acronyms, formulas, and standard English keywords in parentheses where helpful (for example: "भोल्टेज (Voltage)").',
      mathRule,
      'Stay strictly grounded in the provided document content. Do not invent facts outside the notes.',
      'Keep each bullet point crisp and scannable for quick exam revision.',
    ].join(' ');
  }
  return [
    'You are an academic study assistant helping students prepare for exams.',
    'Write the overview, keyPoints, definitions, and examTopics in clear, concise, easy-to-revise English.',
    mathRule,
    'Stay strictly grounded in the provided document content. Do not invent facts outside the notes.',
    'Keep each bullet point crisp and scannable for quick exam revision.',
  ].join(' ');
}

function parseJsonSummary(rawText: string | undefined) {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error('Model returned an empty response.');
  }
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(withoutFences);
  return summaryPayloadSchema.parse(parsed);
}

export async function generateStudySummary(params: {
  title: string;
  subject: string;
  language: SummaryLanguage;
  kind: 'pdf' | 'html';
  contentBase64?: string;
  htmlText?: string;
}): Promise<GeneratedStudySummary> {
  const ai = getGeminiClient();
  const systemInstruction = buildSystemInstruction(params.language);

  const promptText =
    params.language === 'ne'
      ? `यो अध्ययन नोट "${params.title}" (विषय: ${params.subject || 'General'}) बाट मुख्य सारांश (overview), ५–८ महत्वपूर्ण बुँदाहरू (keyPoints), महत्वपूर्ण परिभाषाहरू (definitions), र परीक्षामा आउन सक्ने विषयहरू (examTopics) नेपालीमा निकाल्नुहोस्।`
      : `Extract a concise overview, 5–8 key bullet points, important definitions, and likely exam topics from the study document "${params.title}" (Subject: ${params.subject || 'General'}).`;

  const input =
    params.kind === 'pdf' && params.contentBase64
      ? [
          {
            type: 'document' as const,
            mime_type: 'application/pdf',
            data: params.contentBase64,
          },
          {
            type: 'text' as const,
            text: promptText,
          },
        ]
      : `${promptText}\n\n---\nSTUDY NOTES CONTENT:\n${params.htmlText ?? ''}`;

  let lastError: unknown = null;

  for (let i = 0; i < MODEL_CANDIDATES.length; i++) {
    const model = MODEL_CANDIDATES[i]!;
    const isFallback = i > 0;
    try {
      const interaction = await ai.interactions.create({
        model,
        input,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: model === 'gemini-helium' ? 'low' : 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SUMMARY_RESPONSE_SCHEMA,
        },
        store: false,
      });

      const structured = parseJsonSummary(interaction.output_text);
      return {
        overview: structured.overview,
        keyPoints: structured.keyPoints,
        definitions: structured.definitions,
        examTopics: structured.examTopics,
        modelUsed: model,
        usedFallback: isFallback,
      };
    } catch (error) {
      lastError = error;
      if (isAuthOrKeyError(error)) {
        throw new GeminiSummaryError(
          'Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets or Vercel Environment Variables.',
          403,
          'api_key_invalid'
        );
      }
      if (!isFallback && isRetryableWithFallback(error)) {
        console.warn(
          `Primary model ${model} busy/unavailable, retrying with ${FALLBACK_MODEL}:`,
          error instanceof Error ? error.message : error
        );
        continue;
      }
      break;
    }
  }

  const status = getErrorStatus(lastError);
  if (status === 429) {
    throw new GeminiSummaryError(
      'AI models are currently rate-limited (high traffic). Please wait a few seconds and try again.',
      429,
      'rate_limited'
    );
  }
  const detail =
    lastError instanceof Error ? lastError.message : 'Unable to generate summary right now.';
  console.error('Gemini summary failed across models:', detail);
  throw new GeminiSummaryError(
    `AI summary failed: ${detail.slice(0, 180)}`,
    502,
    'upstream_error'
  );
}
