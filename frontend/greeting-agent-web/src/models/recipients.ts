import type { Pagination } from './admin';

export interface Recipient {
  id: string;
  name: string;
  email: string | null;
  mobile: string;
  dateOfBirth: string | null;
  age: number | null;
  gender: string | null;
  place: string | null;
  anniversaryDate: string | null;
  preferredLanguage: string;
  optedIn: boolean;
  optedOut: boolean;
  createdAtUtc: string;
}

export interface RecipientFilters {
  q: string;
  gender: string;   // '' | male | female | other | unspecified
  language: string; // '' | language code
  consent: string;  // '' | opted_in | unconfirmed | opted_out
  ageMin: string;
  ageMax: string;
}

export const NO_FILTERS: RecipientFilters = {
  q: '', gender: '', language: '', consent: '', ageMin: '', ageMax: '',
};

export interface RecipientsResponse {
  recipients: Recipient[];
  pagination: Pagination;
}

export interface RecipientGroup {
  id: string;
  name: string;
  memberCount: number;
}

export interface ImportResult {
  created: number;
  updated: number;
  rejected: number;
  errors: { row: number; message: string }[];
}

export interface RecipientInput {
  name: string;
  email: string;
  mobile: string;
  dob: string;
  language: string;
  gender: string;
  place: string;
  anniversary: string;
  consentConfirmed: boolean;
}
