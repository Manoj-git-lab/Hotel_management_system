import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import type { Express, Request, Response } from 'express';
import { validateTranslationTexts } from '../src/shared/aiValidation';
import { createRateLimiter } from './auth';

const GEMINI_MODEL = 'gemini-4-hydrogen';

const translateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxAttempts: 20,
  message: 'Too many translation requests. Please wait a few minutes before trying again.',
});

export class AiServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AiServiceError(
      503,
      'Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to use AI features.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractCleanErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string }; message?: string };
      if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
        return parsed.error.message.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Fall through to raw message
    }
  }
  return trimmed;
}

function toUserFacingAiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  const cleanMsg = extractCleanErrorMessage(raw);
  const upper = raw.toUpperCase();

  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403') || upper.includes('401')) {
    return new AiServiceError(
      502,
      'Unable to authenticate with Gemini API. Check GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return new AiServiceError(
      429,
      'Gemini API rate limit or quota was reached. Please wait a moment or check your billing quota in Settings > Secrets.'
    );
  }
  if (upper.includes('UNAVAILABLE') || upper.includes('503') || upper.includes('HIGH DEMAND')) {
    return new AiServiceError(
      503,
      'The AI service is experiencing temporary high demand. Please try again in a few seconds.'
    );
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return new AiServiceError(502, 'The requested Gemini model is unavailable right now.');
  }
  return new AiServiceError(502, cleanMsg || 'Unable to reach Gemini AI service right now.');
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [600, 1400];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const mapped = toUserFacingAiError(err);
      const isNonRetryable =
        err instanceof AiServiceError && err.status === 503 && err.message.includes('not configured')
        || mapped.status === 429
        || mapped.status === 400
        || mapped.status === 403;
      if (isNonRetryable || attempt === delays.length) {
        throw mapped;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
  throw toUserFacingAiError(lastErr);
}

function sendAiError(res: Response, err: unknown): void {
  const mapped = toUserFacingAiError(err);
  res.status(mapped.status).json({ error: mapped.message });
}

export function registerAiRoutes(app: Express): void {
  // Localization / Translation for property details
  app.post('/api/ai/translate', translateLimiter, async (req: Request, res: Response) => {
    const check = validateTranslationTexts(req.body?.texts, req.body?.targetLanguage);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    try {
      const ai = getAiClient();
      const response: GenerateContentResponse = await withRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents:
            `Translate each item below into natural, welcoming hospitality ${check.targetLanguage}. ` +
            `Preserve exact item keys, proper hotel names, currency symbols (₹), and numbers accurately.\n\n` +
            JSON.stringify(check.entries),
          config: {
            systemInstruction:
              'You are a professional hospitality translator for StayEase. Output accurate, natural translations strictly following the requested JSON schema.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      key: { type: Type.STRING },
                      translatedText: { type: Type.STRING },
                    },
                    required: ['key', 'translatedText'],
                  },
                },
              },
              required: ['translations'],
            },
          },
        })
      );

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        translations?: { key?: string; translatedText?: string }[];
      };

      const mapped: Record<string, string> = {};
      if (Array.isArray(parsed.translations)) {
        for (const item of parsed.translations) {
          if (item.key && typeof item.translatedText === 'string') {
            mapped[item.key] = item.translatedText;
          }
        }
      }

      if (Object.keys(mapped).length === 0) {
        res.status(502).json({ error: 'Translation returned no results. Please try again.' });
        return;
      }

      res.json({
        targetLanguage: check.targetLanguage,
        translations: mapped,
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });
}
