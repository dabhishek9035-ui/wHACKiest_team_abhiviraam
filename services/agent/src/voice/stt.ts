import { speechLanguageCode, transcriptLocale } from './languages.js';

const API = 'https://api.elevenlabs.io/v1/speech-to-text';
export async function transcribeAudio(audio: Buffer, mime: string, languageHint?: string) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY is required for speech recognition');
  if (!audio.length || audio.length > 20 * 1024 * 1024) throw new Error('Audio must be between 1 byte and 20 MB');
  // MediaRecorder commonly reports values such as `audio/webm;codecs=opus`.
  const contentType = mime.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const extension = contentType.includes('wav') ? 'wav' : contentType.includes('webm') ? 'webm' : contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3' : contentType.includes('mp4') ? 'm4a' : contentType.includes('opus') ? 'opus' : contentType.includes('ogg') ? 'ogg' : contentType.includes('flac') ? 'flac' : undefined;
  if (!extension) throw new Error(`Unsupported audio MIME type: ${mime}`);
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: contentType }), `recording.${extension}`);
  form.append('model_id', 'scribe_v2');
  form.append('tag_audio_events', 'false');
  form.append('timestamps_granularity', 'none');
  if (languageHint) form.append('language_code', speechLanguageCode(languageHint));
  const response = await fetch(API, {
    method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(90_000)
  });
  if (!response.ok) throw new Error(`ElevenLabs transcription failed (HTTP ${response.status}).`);
  const data = await response.json() as { text?: string; language_code?: string; language_probability?: number };
  if (!data.text?.trim()) throw new Error('No speech was transcribed.');
  return {
    text: data.text,
    language: data.language_code ? transcriptLocale(data.language_code) : languageHint ?? 'unknown',
    confidence: data.language_probability
  };
}
