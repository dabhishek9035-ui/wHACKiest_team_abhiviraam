export const LANGUAGE_CAPABILITIES = {
  'en-IN': { label: 'English (India)', stt: true, tts: true },
  'hi-IN': { label: 'Hindi', stt: true, tts: true },
  'bn-IN': { label: 'Bengali', stt: true, tts: true },
  'gu-IN': { label: 'Gujarati', stt: true, tts: true },
  'kn-IN': { label: 'Kannada', stt: true, tts: true },
  'ml-IN': { label: 'Malayalam', stt: true, tts: true },
  'mr-IN': { label: 'Marathi', stt: true, tts: true },
  'od-IN': { label: 'Odia', stt: true, tts: true },
  'pa-IN': { label: 'Punjabi', stt: true, tts: true },
  'ta-IN': { label: 'Tamil', stt: true, tts: true },
  'te-IN': { label: 'Telugu', stt: true, tts: true }
} as const;
export type SupportedLanguage = keyof typeof LANGUAGE_CAPABILITIES;
export function supportsVoice(language: string) { return Object.hasOwn(LANGUAGE_CAPABILITIES, language); }

// Pengu historically stores Odia as od-IN. ElevenLabs accepts its ISO code, or.
export function speechLanguageCode(locale: string): string {
  return locale === 'od-IN' ? 'or' : locale.split('-')[0]!;
}

export function transcriptLocale(code: string): string {
  // Scribe may return either a two-letter or a three-letter language code.
  const canonical = new Intl.Locale(code).language;
  return Object.keys(LANGUAGE_CAPABILITIES).find(locale => speechLanguageCode(locale) === canonical) ?? code;
}
