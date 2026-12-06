/** Values a WhatsApp template variable ({{n}}) can be filled with. */
export const VARIABLE_SOURCES = [
  'FIRST_NAME', 'FULL_NAME', 'AUDIO_LINK', 'PLACE', 'PLAN_NAME', 'TODAY',
  'AGE', 'YEARS_MARRIED', 'FIXED',
] as const;

export type VariableSource = (typeof VARIABLE_SOURCES)[number];

export interface TemplateVariable {
  source: VariableSource;
  /** Only for FIXED. */
  text?: string;
}

export const DEFAULT_VARIABLES: TemplateVariable[] = [
  { source: 'FIRST_NAME' }, { source: 'AUDIO_LINK' },
];

const MAX_VARIABLES = 20;

/** Validates user input; returns the cleaned list or an error message. */
export function validateVariables(input: unknown): { value: TemplateVariable[] } | { error: string } {
  if (input === undefined || input === null) return { value: DEFAULT_VARIABLES };
  if (!Array.isArray(input) || input.length > MAX_VARIABLES) {
    return { error: `Template variables must be a list of at most ${MAX_VARIABLES}.` };
  }
  const out: TemplateVariable[] = [];
  for (const v of input as { source?: unknown; text?: unknown }[]) {
    if (!v || !(VARIABLE_SOURCES as readonly string[]).includes(v.source as string)) {
      return { error: 'A template variable has an unknown value type.' };
    }
    if (v.source === 'FIXED') {
      const text = typeof v.text === 'string' ? v.text.trim() : '';
      if (!text || text.length > 200) {
        return { error: 'Fixed text variables need text (max 200 characters).' };
      }
      out.push({ source: 'FIXED', text });
    } else {
      out.push({ source: v.source as VariableSource });
    }
  }
  return { value: out };
}

export function parseVariables(stored: string | null): TemplateVariable[] {
  if (!stored) return DEFAULT_VARIABLES;
  try {
    const r = validateVariables(JSON.parse(stored));
    return 'value' in r ? r.value : DEFAULT_VARIABLES;
  } catch {
    return DEFAULT_VARIABLES;
  }
}

export interface VariableContext {
  firstName: string;
  fullName: string;
  link: string;
  place: string | null;
  planName: string;
  /** YYYY-MM-DD the message is for. */
  forDate: string;
  dateOfBirth: string | null;
  anniversaryDate: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole years from a YYYY-MM-DD start to a YYYY-MM-DD end. */
function yearsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}

/** Meta rejects newlines, tabs and long space runs inside a parameter. */
const clean = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 1000);

/** Resolves each variable to text, or explains which value is missing. */
export function resolveVariables(
  variables: TemplateVariable[], ctx: VariableContext
): { values: string[] } | { error: string } {
  const values: string[] = [];
  for (const [i, v] of variables.entries()) {
    let value: string | null;
    switch (v.source) {
      case 'FIRST_NAME': value = ctx.firstName; break;
      case 'FULL_NAME': value = ctx.fullName; break;
      case 'AUDIO_LINK': value = ctx.link; break;
      case 'PLACE': value = ctx.place; break;
      case 'PLAN_NAME': value = ctx.planName; break;
      case 'FIXED': value = v.text ?? null; break;
      case 'TODAY': {
        const [y, m, d] = ctx.forDate.split('-').map(Number);
        value = `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
        break;
      }
      case 'AGE':
        value = ctx.dateOfBirth ? String(yearsBetween(ctx.dateOfBirth, ctx.forDate)) : null;
        break;
      case 'YEARS_MARRIED':
        value = ctx.anniversaryDate ? String(yearsBetween(ctx.anniversaryDate, ctx.forDate)) : null;
        break;
    }
    const text = value ? clean(value) : '';
    if (!text) {
      return { error: `Variable {{${i + 1}}} (${v.source.toLowerCase().replace('_', ' ')}) has no value for this recipient.` };
    }
    values.push(text);
  }
  return { values };
}

// ---- Placeholders in the spoken message text --------------------------------

/** {placeholder}s allowed in a plan's message text (matched case-insensitively). */
export const MESSAGE_PLACEHOLDERS = [
  'firstName', 'name', 'place', 'planName', 'date', 'age', 'yearsMarried',
] as const;

export interface MessageContext {
  name: string;
  place: string | null;
  planName: string;
  /** YYYY-MM-DD the message is for. */
  forDate: string;
  dateOfBirth: string | null;
  anniversaryDate: string | null;
}

const PLACEHOLDER = /\{([A-Za-z]+)\}/g;
const KNOWN = new Map(MESSAGE_PLACEHOLDERS.map(p => [p.toLowerCase(), p]));

/** Placeholders in the text that are not supported (typos), without braces. */
export function unknownPlaceholders(template: string): string[] {
  const bad = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER)) {
    if (!KNOWN.has(m[1].toLowerCase())) bad.add(m[1]);
  }
  return [...bad];
}

/**
 * Fills the placeholders for one recipient. Returns an error naming the first
 * value the recipient does not have, so a message never speaks a blank.
 */
export function renderMessageText(
  template: string, ctx: MessageContext
): { text: string } | { error: string } {
  const full = ctx.name.trim();
  const values: Record<string, string | null> = {
    firstname: full.split(/\s+/)[0] || full,
    name: full,
    place: ctx.place?.trim() || null,
    planname: ctx.planName,
    date: (() => {
      const [y, m, d] = ctx.forDate.split('-').map(Number);
      return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
    })(),
    age: ctx.dateOfBirth ? String(yearsBetween(ctx.dateOfBirth, ctx.forDate)) : null,
    yearsmarried: ctx.anniversaryDate ? String(yearsBetween(ctx.anniversaryDate, ctx.forDate)) : null,
  };

  let missing: string | null = null;
  const text = template.replace(PLACEHOLDER, (whole, word: string) => {
    const key = word.toLowerCase();
    if (!KNOWN.has(key)) return whole;
    const v = values[key];
    if (!v) { missing ??= KNOWN.get(key)!; return ''; }
    return v;
  });
  return missing
    ? { error: `The message uses {${missing}} but this recipient has no value for it.` }
    : { text };
}
