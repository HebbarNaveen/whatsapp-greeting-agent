import { resolveLanguage } from '../lib/languages';
/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const src = text.replace(/^﻿/, '');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];

    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(v => v.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }

  row.push(field);
  if (row.some(v => v.trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIASES: Record<string, string> = {
  name: 'name', fullname: 'name', 'full name': 'name',
  email: 'email', 'email address': 'email',
  mobile: 'mobile', 'mobile number': 'mobile', phone: 'mobile',
  'phone number': 'mobile', whatsapp: 'mobile',
  dob: 'dob', 'date of birth': 'dob', birthday: 'dob', birthdate: 'dob',
  language: 'language', 'preferred language': 'language', lang: 'language',
  gender: 'gender', sex: 'gender',
  place: 'place', city: 'place', location: 'place', 'city/place': 'place',
  anniversary: 'anniversary', 'anniversary date': 'anniversary',
  'wedding anniversary': 'anniversary',
};

export interface RecipientInput {
  name: string;
  email: string | null;
  mobileE164: string;
  dateOfBirth: string | null;
  preferredLanguage: string;
  gender: string | null;
  place: string | null;
  anniversaryDate: string | null;
}

export function normalizeGender(value: string): string | null | undefined {
  const v = value.trim().toLowerCase();
  if (v === '') return null;
  if (['m', 'male', 'man'].includes(v)) return 'male';
  if (['f', 'female', 'woman'].includes(v)) return 'female';
  if (['o', 'other', 'non-binary', 'nonbinary', 'prefer not to say'].includes(v)) return 'other';
  return undefined; // invalid
}

export function normalizeMobile(value: string): string | null {
  const cleaned = value.trim().replace(/[\s\-().]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

export function normalizeDob(value: string): string | null {
  const v = value.trim();
  let y: number, m: number, d: number;

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v))) {
    // DD/MM/YYYY
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else return null;

  const date = new Date(Date.UTC(y, m - 1, d));
  const valid =
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d && y >= 1900 && date.getTime() <= Date.now();

  return valid
    ? `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    : null;
}

export function normalizeLanguage(value: string): string | null {
  return resolveLanguage(value);
}

export function validateRecipient(raw: {
  name?: string; email?: string; mobile?: string; dob?: string; language?: string;
  gender?: string; place?: string; anniversary?: string;
}): { value?: RecipientInput; error?: string } {
  const name = (raw.name ?? '').trim();
  if (!name || name.length > 100) return { error: 'Name is required (max 100 characters).' };

  const mobileE164 = normalizeMobile(raw.mobile ?? '');
  if (!mobileE164) {
    return { error: 'Mobile must include the country code, e.g. +919876543210.' };
  }

  const email = (raw.email ?? '').trim();
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320)) {
    return { error: 'Email is not valid.' };
  }

  let dateOfBirth: string | null = null;
  if ((raw.dob ?? '').trim()) {
    dateOfBirth = normalizeDob(raw.dob!);
    if (!dateOfBirth) return { error: 'DOB must be YYYY-MM-DD or DD/MM/YYYY.' };
  }

  const preferredLanguage = normalizeLanguage(raw.language ?? '');
  if (!preferredLanguage) return { error: 'Language must be English or an Indian language, e.g. "Hindi : hi" or "hi".' };

  const gender = normalizeGender(raw.gender ?? '');
  if (gender === undefined) return { error: 'Gender must be male, female or other.' };

  const place = (raw.place ?? '').trim();
  if (place.length > 100) return { error: 'Place is too long (max 100 characters).' };

  let anniversaryDate: string | null = null;
  if ((raw.anniversary ?? '').trim()) {
    anniversaryDate = normalizeDob(raw.anniversary!);
    if (!anniversaryDate) {
      return { error: 'Anniversary must be YYYY-MM-DD or DD/MM/YYYY.' };
    }
  }

  return {
    value: {
      name, email: email || null, mobileE164, dateOfBirth, preferredLanguage,
      gender, place: place || null, anniversaryDate,
    },
  };
}

export function mapHeaders(header: string[]): Record<string, number> | null {
  const map: Record<string, number> = {};
  header.forEach((h, i) => {
    const key = HEADER_ALIASES[h.trim().toLowerCase()];
    if (key && !(key in map)) map[key] = i;
  });
  return 'name' in map && 'mobile' in map ? map : null;
}
