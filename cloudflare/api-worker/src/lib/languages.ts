/** Supported recipient languages: English plus the 22 scheduled Indian languages. */
export const LANGUAGES: { name: string; code: string }[] = [
  { name: 'English', code: 'en' },
  { name: 'Assamese', code: 'as' },
  { name: 'Bengali', code: 'bn' },
  { name: 'Bodo', code: 'brx' },
  { name: 'Dogri', code: 'doi' },
  { name: 'Gujarati', code: 'gu' },
  { name: 'Hindi', code: 'hi' },
  { name: 'Kannada', code: 'kn' },
  { name: 'Kashmiri', code: 'ks' },
  { name: 'Konkani', code: 'kok' },
  { name: 'Maithili', code: 'mai' },
  { name: 'Malayalam', code: 'ml' },
  { name: 'Manipuri', code: 'mni' },
  { name: 'Marathi', code: 'mr' },
  { name: 'Nepali', code: 'ne' },
  { name: 'Odia', code: 'or' },
  { name: 'Punjabi', code: 'pa' },
  { name: 'Sanskrit', code: 'sa' },
  { name: 'Santali', code: 'sat' },
  { name: 'Sindhi', code: 'sd' },
  { name: 'Tamil', code: 'ta' },
  { name: 'Telugu', code: 'te' },
  { name: 'Urdu', code: 'ur' },
];

/**
 * Accepts "hi", "Hindi", or "Hindi : hi" (any case); blank means English.
 * Returns the language code, or null if unsupported.
 */
export function resolveLanguage(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (v === '') return 'en';
  const tail = v.includes(':') ? v.split(':').pop()!.trim() : v;
  const head = v.includes(':') ? v.split(':')[0].trim() : v;
  const hit = LANGUAGES.find(l => l.code === tail || l.name.toLowerCase() === head);
  return hit ? hit.code : null;
}
