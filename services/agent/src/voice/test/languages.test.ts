import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGE_CAPABILITIES, supportsVoice } from '../languages.js';
import { synthesizeSpeech } from '../tts.js';
import { createVoiceService } from '../routes.js';

test('voice capability table includes only the configured desktop languages', () => {
  assert.equal(supportsVoice('en-IN'), true);
  assert.equal(supportsVoice('hi-IN'), true);
  assert.equal(supportsVoice('as-IN'), false);
  assert.equal(Object.keys(LANGUAGE_CAPABILITIES).length, 11);
});
test('unsupported language is explicit and does not require a provider key', async () => {
  assert.deepEqual(await synthesizeSpeech('hello', 'as-IN'), { unsupported: true, reason: 'Speech playback is unavailable for as-IN.' });
});

test('desktop voice service sends Scribe recordings and returns Eleven v3 MP3 replies', async t => {
  const oldKey = process.env.ELEVENLABS_API_KEY;
  const oldVoice = process.env.ELEVENLABS_VOICE_ID;
  t.after(() => {
    if (oldKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = oldKey;
    if (oldVoice === undefined) delete process.env.ELEVENLABS_VOICE_ID;
    else process.env.ELEVENLABS_VOICE_ID = oldVoice;
  });
  process.env.ELEVENLABS_API_KEY = 'test-key';
  process.env.ELEVENLABS_VOICE_ID = 'test-voice';
  const recording = Buffer.from('fixture');
  const mp3 = Uint8Array.from([0x49, 0x44, 0x33]);
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('xi-api-key'), 'test-key');
    if (url === 'https://api.elevenlabs.io/v1/speech-to-text') {
      const form = init.body as FormData;
      assert.equal(form.get('model_id'), 'scribe_v2');
      assert.equal(form.get('language_code'), 'te');
      const file = form.get('file') as File;
      assert.equal(file.type, 'audio/webm');
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), recording);
      return Response.json({ text: 'Hello', language_code: 'tel', language_probability: 0.95 });
    }
    assert.equal(url, 'https://api.elevenlabs.io/v1/text-to-speech/test-voice?output_format=mp3_44100_128');
    assert.deepEqual(JSON.parse(String(init.body)), { model_id: 'eleven_v3', language_code: 'or', text: 'Hello' });
    return new Response(mp3, { headers: { 'Content-Type': 'audio/mpeg' } });
  });
  const voice = createVoiceService();
  assert.deepEqual(await voice.transcribe({ audio: recording.toString('base64'), mime: 'audio/webm;codecs=opus', languageHint: 'te-IN' }),
    { text: 'Hello', language: 'te-IN', confidence: 0.95 });
  assert.deepEqual(await voice.synthesize({ text: 'Hello', language: 'od-IN' }),
    { mime: 'audio/mpeg', audioBase64: Buffer.from(mp3).toString('base64') });
});
