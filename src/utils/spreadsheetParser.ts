import * as XLSX from '@e965/xlsx';

export const MAX_SPREADSHEET_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const EXCEL_FILE_ACCEPT = [
  '.xlsx',
  '.xls',
  '.xlsm',
  '.xlsb',
  '.xltx',
  '.xltm',
  '.xlt',
  '.ods',
  '.fods',
  '.csv',
  '.tsv',
  '.txt',
  '.xml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  'text/tab-separated-values',
].join(',');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const RECOGNIZED_HEADER_KEYS = new Set([
  'cedula',
  'documento',
  'numero_cedula',
  'cc',
  'referencia',
  'reference',
  'ref',
  'numero_registro',
  'registro',
  'registration_number',
  'nombre',
  'nombre_titular',
  'titular',
  'valor',
  'monto',
  'concepto',
]);

export function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Normalizes common Excel/Colombian date strings (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, YYYY/MM/DD)
 * into canonical YYYY-MM-DD format. Returns the trimmed original value if not a recognized date.
 */
export function normalizeSpreadsheetDate(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  // Already YYYY-MM-DD (optionally with trailing timestamp)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (Colombian / Spanish Excel format)
  const dmyMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return trimmed;
}

/**
 * RFC-4180 aware CSV/TSV parser supporting comma (,), semicolon (;), and tab (\t) delimiters
 * so spreadsheets exported from Spanish/Colombian Excel or Google Sheets parse reliably.
 */
export function parseCsvRows(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = clean.split('\n').find((line) => line.trim().length > 0) ?? '';
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;

  let delimiter = ',';
  if (tabCount > semicolonCount && tabCount > commaCount) {
    delimiter = '\t';
  } else if (semicolonCount > commaCount) {
    delimiter = ';';
  }

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        matrix.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    matrix.push(row);
  }

  return matrixToRecords(matrix);
}

function matrixToRecords(matrix: string[][]): Record<string, string>[] {
  if (matrix.length < 2) return [];

  // Locate header row (first non-empty row, or first row with recognized headers within top 5 rows)
  let headerRowIndex = 0;
  const searchLimit = Math.min(matrix.length - 1, 5);
  for (let idx = 0; idx < searchLimit; idx += 1) {
    const normalized = matrix[idx].map(normalizeHeaderKey);
    if (normalized.some((key) => RECOGNIZED_HEADER_KEYS.has(key))) {
      headerRowIndex = idx;
      break;
    }
  }

  const headers = matrix[headerRowIndex].map(normalizeHeaderKey);
  const records: Record<string, string>[] = [];

  for (let r = headerRowIndex + 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    if (!cells || !cells.some((cell) => String(cell ?? '').trim().length > 0)) {
      continue;
    }
    const obj: Record<string, string> = Object.create(null);
    headers.forEach((header, idx) => {
      if (header && !FORBIDDEN_KEYS.has(header)) {
        obj[header] = String(cells[idx] ?? '').trim();
      }
    });
    records.push(obj);
  }
  return records;
}

function formatCellValue(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return '';
    // Use UTC components with +12h rounding tolerance to avoid Excel midnight timezone off-by-one
    const adjusted = new Date(cell.getTime() + 12 * 60 * 60 * 1000);
    const y = adjusted.getUTCFullYear();
    const m = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(adjusted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof cell === 'boolean') {
    return cell ? 'SI' : 'NO';
  }
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return '';
    return Number.isInteger(cell) ? String(cell) : String(cell);
  }
  return String(cell).trim();
}

function hasBinaryWorkbookSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // ZIP container (.xlsx, .xlsm, .xlsb, .ods, .xltx, .xltm) -> PK\x03\x04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return true;
  }
  // OLE2 Compound Binary (.xls, .xlt) -> D0 CF 11 E0
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return true;
  }
  return false;
}

export function isHtmlResponseBytes(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 512));
  if (hasBinaryWorkbookSignature(bytes)) return false;
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim().toLowerCase();
  return (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.includes('<head>') ||
    sample.includes('accounts.google.com/servicelogin')
  );
}

/**
 * Parses ANY Excel workbook (.xlsx, .xls, .xlsm, .xlsb, .xltx, .xltm, .xlt, .ods, .fods, Excel XML)
 * as well as CSV / TSV / TXT files into normalized row objects.
 */
export function parseSpreadsheetBuffer(
  buffer: ArrayBuffer,
  filename = ''
): { rows: Record<string, string>[]; sheetName?: string } {
  if (!buffer || buffer.byteLength === 0) {
    return { rows: [] };
  }
  if (buffer.byteLength > MAX_SPREADSHEET_FILE_BYTES) {
    throw new Error('El archivo supera el tamaño máximo permitido de 10 MB.');
  }

  const bytes = new Uint8Array(buffer);
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const looksBinary = hasBinaryWorkbookSignature(bytes);

  // Plain CSV/TSV/TXT: decode directly as UTF-8 so Spanish accents never break
  if (!looksBinary && (ext === 'csv' || ext === 'tsv' || ext === 'txt')) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { rows: parseCsvRows(text) };
  }

  // If no extension and plain text (not XML/HTML/binary), try CSV first if it clearly has delimited rows
  if (!looksBinary && !ext) {
    const sample = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, Math.min(bytes.length, 2048)))
      .trim();
    if (!sample.startsWith('<') && (sample.includes(',') || sample.includes(';') || sample.includes('\t'))) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const csvRows = parseCsvRows(text);
      if (csvRows.length > 0) {
        return { rows: csvRows };
      }
    }
  }

  // Universal Excel workbook parser via SheetJS (.xlsx, .xls, .xlsm, .xlsb, .ods, XML 2003, etc.)
  const workbook = XLSX.read(bytes, {
    type: 'array',
    cellDates: true,
    dense: false,
  });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    return { rows: [] };
  }

  let fallbackResult: { rows: Record<string, string>[]; sheetName?: string } = { rows: [] };

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: false,
    });
    const stringMatrix = rawMatrix.map((row) =>
      Array.isArray(row) ? row.map(formatCellValue) : []
    );
    const records = matrixToRecords(stringMatrix);
    if (records.length === 0) continue;

    // Prefer the first worksheet whose headers match expected institutional columns
    const firstKeys = Object.keys(records[0]);
    if (firstKeys.some((k) => RECOGNIZED_HEADER_KEYS.has(k))) {
      return { rows: records, sheetName };
    }
    if (fallbackResult.rows.length === 0) {
      fallbackResult = { rows: records, sheetName };
    }
  }

  return fallbackResult;
}

export async function parseSpreadsheetFile(
  file: File
): Promise<{ rows: Record<string, string>[]; sheetName?: string }> {
  if (file.size > MAX_SPREADSHEET_FILE_BYTES) {
    throw new Error('El archivo supera el tamaño máximo permitido de 10 MB.');
  }
  const buffer = await file.arrayBuffer();
  return parseSpreadsheetBuffer(buffer, file.name);
}

export interface ParsedExternalDriveLink {
  kind: 'sheets' | 'published-sheets' | 'drive-file';
  fileId: string;
  gid?: string;
  canonicalUrl: string;
  directCsvFallbackUrl?: string;
}

const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;
const PUBLISHED_ID_REGEX = /^2PACX-[A-Za-z0-9_-]{10,140}$/;
const GID_REGEX = /^[0-9]{1,20}$/;

/**
 * Parses and strictly validates an external Google Drive or Google Sheets URL.
 * Rejects non-HTTPS or non-Google hosts.
 */
export function parseExternalDriveUrl(rawUrl: string): ParsedExternalDriveLink | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1000) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();

  // Extract optional sheet tab gid from query or hash (#gid=...)
  const rawGid =
    parsed.searchParams.get('gid') ||
    (/(?:^|[#&])gid=(\d{1,20})/.exec(parsed.hash)?.[1] ?? '');
  const gid = GID_REGEX.test(rawGid) ? rawGid : undefined;

  if (host === 'docs.google.com') {
    const pubMatch = /^\/spreadsheets\/d\/e\/(2PACX-[A-Za-z0-9_-]{10,140})(?:\/|$)/.exec(
      parsed.pathname
    );
    if (pubMatch && PUBLISHED_ID_REGEX.test(pubMatch[1])) {
      const pubId = pubMatch[1];
      const gidParam = gid ? `&gid=${gid}&single=true` : '';
      return {
        kind: 'published-sheets',
        fileId: pubId,
        gid,
        canonicalUrl: `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=xlsx${gidParam}`,
        directCsvFallbackUrl: `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=csv${gidParam}`,
      };
    }

    const sheetMatch = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(parsed.pathname);
    if (sheetMatch && DRIVE_ID_REGEX.test(sheetMatch[1])) {
      const fileId = sheetMatch[1];
      const gidParam = gid ? `&gid=${gid}` : '';
      return {
        kind: 'sheets',
        fileId,
        gid,
        canonicalUrl: `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx${gidParam}`,
        directCsvFallbackUrl: `https://docs.google.com/spreadsheets/d/${fileId}/gviz/tq?tqx=out:csv${gidParam}`,
      };
    }
    return null;
  }

  if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
    const pathMatch = /^\/file\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(parsed.pathname);
    const queryId = parsed.searchParams.get('id') || '';
    const candidateId = pathMatch?.[1] || queryId;
    if (candidateId && DRIVE_ID_REGEX.test(candidateId)) {
      return {
        kind: 'drive-file',
        fileId: candidateId,
        gid,
        canonicalUrl: `https://drive.usercontent.google.com/download?id=${candidateId}&export=download&confirm=t`,
      };
    }
    return null;
  }

  return null;
}
