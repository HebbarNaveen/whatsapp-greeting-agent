import { readSheet } from 'read-excel-file/browser';

const pad = (n: number) => String(n).padStart(2, '0');

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  return String(v).trim();
}

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * Reads an .xlsx workbook (the "Recipients" sheet, else the first sheet) and
 * returns its rows as plain text for the import endpoint. Blank rows are kept
 * so row numbers in error messages match the spreadsheet.
 */
export async function readRecipientsWorkbook(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    throw new Error('Please choose an Excel (.xlsx) file. Use the Excel template.');
  }
  let rows: unknown[][];
  try {
    try {
      rows = await readSheet(file, 'Recipients');
    } catch {
      rows = await readSheet(file);
    }
  } catch {
    throw new Error('Could not read this file. Make sure it is a valid Excel (.xlsx) workbook.');
  }
  return rows.map(r => r.map(c => quote(cellText(c))).join(',')).join('\n');
}
