import { speechLanguageCode, supportsVoice } from './languages.js';
import type { SynthesizeOutput } from '@pengu/contracts';

export async function synthesizeSpeech(text: string, language: string): Promise<SynthesizeOutput> {
  if (!supportsVoice(language)) return { unsupported: true, reason: `Speech playback is unavailable for ${language}.` };
  if (!text.trim()) throw new Error('Text is required for speech playback.');
  if (Array.from(text).length > 5000) throw new Error('Eleven v3 accepts up to 5000 characters per reply.');
  const key = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
  if (!key) throw new Error('ELEVENLABS_API_KEY is required for speech synthesis');
  if (!voiceId) throw new Error('Set ELEVENLABS_VOICE_ID to the ElevenLabs voice to use for replies.');
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: 'eleven_v3', language_code: speechLanguageCode(language) }),
    signal: AbortSignal.timeout(90_000)
  });
  if (!response.ok) throw new Error(`ElevenLabs speech synthesis failed (HTTP ${response.status}).`);
  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length) throw new Error('ElevenLabs returned empty audio.');
  return { audioBase64: audio.toString('base64'), mime: 'audio/mpeg' };
}
