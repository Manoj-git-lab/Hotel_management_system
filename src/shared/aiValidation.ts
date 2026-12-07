export interface AiChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB decoded limit

export const SUPPORTED_TRANSLATION_LANGUAGES = [
  'English',
  'Hindi',
  'Telugu',
  'Tamil',
  'Kannada',
  'Spanish',
  'French',
  'German',
  'Japanese',
  'Arabic',
] as const;

export function validateAiChatMessages(raw: unknown): {
  valid: boolean;
  messages: AiChatMessage[];
  error?: string;
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { valid: false, messages: [], error: 'Enter a message for the AI Travel Concierge.' };
  }

  const trimmed = raw.slice(-12);
  const messages: AiChatMessage[] = [];
  for (const item of trimmed) {
    if (!item || typeof item !== 'object') {
      return { valid: false, messages: [], error: 'Invalid chat message format.' };
    }
    const role = (item as { role?: unknown }).role;
    const text = String((item as { text?: unknown }).text ?? '').trim();
    if (role !== 'user' && role !== 'assistant') {
      return { valid: false, messages: [], error: 'Chat message role must be user or assistant.' };
    }
    if (!text) {
      return { valid: false, messages: [], error: 'Chat messages cannot be empty.' };
    }
    if (text.length > 2000) {
      return { valid: false, messages: [], error: 'Chat message exceeds 2000 characters.' };
    }
    messages.push({ role, text });
  }

  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') {
    return { valid: false, messages: [], error: 'Latest message must be from the user.' };
  }

  return { valid: true, messages };
}

export function stripDataUrlPrefix(rawData: string): { mimeType?: string; base64: string } {
  const trimmed = rawData.trim();
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (match) {
    return {
      mimeType: match[1].toLowerCase(),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return { base64: trimmed.replace(/\s+/g, '') };
}

export function validateImagePayload(
  rawMimeType: unknown,
  rawBase64: unknown
): {
  valid: boolean;
  mimeType?: AllowedImageMimeType;
  base64?: string;
  error?: string;
} {
  const parsed = stripDataUrlPrefix(String(rawBase64 ?? ''));
  const mimeCandidate = String(rawMimeType || parsed.mimeType || '').trim().toLowerCase();

  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeCandidate as AllowedImageMimeType)) {
    return {
      valid: false,
      error: 'Upload a JPEG, PNG, or WebP photo.',
    };
  }

  if (!parsed.base64 || parsed.base64.length < 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(parsed.base64)) {
    return {
      valid: false,
      error: 'Invalid or empty image payload.',
    };
  }

  const padding = parsed.base64.endsWith('==') ? 2 : parsed.base64.endsWith('=') ? 1 : 0;
  const decodedBytes = Math.floor((parsed.base64.length * 3) / 4) - padding;
  if (decodedBytes <= 0 || decodedBytes > MAX_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'Image must be 4 MB or smaller.',
    };
  }

  return {
    valid: true,
    mimeType: mimeCandidate as AllowedImageMimeType,
    base64: parsed.base64,
  };
}

export function validateTranslationTexts(
  rawTexts: unknown,
  rawLanguage: unknown
): {
  valid: boolean;
  targetLanguage: string;
  entries: { key: string; text: string }[];
  error?: string;
} {
  const targetLanguage = String(rawLanguage ?? '').trim();
  if (
    !targetLanguage ||
    !SUPPORTED_TRANSLATION_LANGUAGES.some((lang) => lang.toLowerCase() === targetLanguage.toLowerCase())
  ) {
    return {
      valid: false,
      targetLanguage: '',
      entries: [],
      error: 'Select a supported target language.',
    };
  }

  const normalizedLang =
    SUPPORTED_TRANSLATION_LANGUAGES.find((lang) => lang.toLowerCase() === targetLanguage.toLowerCase()) ||
    targetLanguage;

  if (typeof rawTexts === 'string') {
    const text = rawTexts.trim();
    if (!text) {
      return { valid: false, targetLanguage: normalizedLang, entries: [], error: 'Enter text to translate.' };
    }
    if (text.length > 4000) {
      return {
        valid: false,
        targetLanguage: normalizedLang,
        entries: [],
        error: 'Text to translate cannot exceed 4000 characters.',
      };
    }
    return {
      valid: true,
      targetLanguage: normalizedLang,
      entries: [{ key: 'text', text }],
    };
  }

  if (!rawTexts || typeof rawTexts !== 'object' || Array.isArray(rawTexts)) {
    return {
      valid: false,
      targetLanguage: normalizedLang,
      entries: [],
      error: 'Provide text or key/value fields to translate.',
    };
  }

  const entries: { key: string; text: string }[] = [];
  let totalChars = 0;
  for (const [k, v] of Object.entries(rawTexts as Record<string, unknown>)) {
    const key = String(k).trim();
    const text = String(v ?? '').trim();
    if (!key || !text) continue;
    totalChars += text.length;
    if (totalChars > 6000) {
      return {
        valid: false,
        targetLanguage: normalizedLang,
        entries: [],
        error: 'Combined text length exceeds 6000 characters.',
      };
    }
    entries.push({ key, text });
  }

  if (entries.length === 0 || entries.length > 20) {
    return {
      valid: false,
      targetLanguage: normalizedLang,
      entries: [],
      error: 'Provide between 1 and 20 non-empty fields to translate.',
    };
  }

  return {
    valid: true,
    targetLanguage: normalizedLang,
    entries,
  };
}
