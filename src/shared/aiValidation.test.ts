import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripDataUrlPrefix,
  validateAiChatMessages,
  validateImagePayload,
  validateTranslationTexts,
} from './aiValidation';

test('validateAiChatMessages accepts valid user conversation and trims history', () => {
  const res = validateAiChatMessages([
    { role: 'user', text: 'Hello' },
    { role: 'assistant', text: 'Hi there!' },
    { role: 'user', text: 'Recommend a hotel in Goa under 7000.' },
  ]);
  assert.equal(res.valid, true);
  assert.equal(res.messages.length, 3);
});

test('validateAiChatMessages rejects empty or non-user trailing message', () => {
  assert.equal(validateAiChatMessages([]).valid, false);
  assert.equal(validateAiChatMessages([{ role: 'assistant', text: 'Hi' }]).valid, false);
  assert.equal(validateAiChatMessages([{ role: 'user', text: '   ' }]).valid, false);
});

test('validateImagePayload validates data URLs, mime allowlist, and size', () => {
  const sampleBase64 = Buffer.from('fake-png-header-bytes-1234567890').toString('base64');
  const parsed = stripDataUrlPrefix(`data:image/png;base64,${sampleBase64}`);
  assert.equal(parsed.mimeType, 'image/png');
  assert.equal(parsed.base64, sampleBase64);

  const ok = validateImagePayload('image/png', `data:image/png;base64,${sampleBase64}`);
  assert.equal(ok.valid, true);
  assert.equal(ok.mimeType, 'image/png');

  const badMime = validateImagePayload('image/svg+xml', sampleBase64);
  assert.equal(badMime.valid, false);
});

test('validateTranslationTexts checks supported language and non-empty fields', () => {
  const single = validateTranslationTexts('Welcome to Grand Azure Resort', 'Hindi');
  assert.equal(single.valid, true);
  assert.equal(single.entries.length, 1);

  const batch = validateTranslationTexts(
    { hotelDesc: 'Oceanfront sanctuary.', rt1: 'King bed with balcony.' },
    'telugu'
  );
  assert.equal(batch.valid, true);
  assert.equal(batch.targetLanguage, 'Telugu');
  assert.equal(batch.entries.length, 2);

  const badLang = validateTranslationTexts('Hello', 'Klingon');
  assert.equal(badLang.valid, false);
});
