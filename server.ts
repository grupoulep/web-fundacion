import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  claimAdminCredentialsOnce,
  createPazYSalvo,
  deleteAuditLogs,
  deletePaymentByCedula,
  deletePazYSalvoById,
  getPaymentByCedula,
  getPazYSalvoById,
  getStoredAdminCredentials,
  listAllPazYSalvos,
  listAuditLogs,
  listPayments,
  listPublishedPazYSalvos,
  markPaymentPaidByCedula,
  recordAuditLog,
  togglePaymentPaid,
  updatePazYSalvo,
  upsertPayment,
} from './src/db/tramites.ts';
import {
  createBoldPaymentSession,
  deleteBoldPaymentsByIds,
  findBoldPaymentByTransactionId,
  listAllBoldPayments,
  listApprovedBoldPaymentsByCedula,
  listBoldPaymentsByCedula,
  markBoldPaymentFirestoreSynced,
  recordBoldWebhookEvent,
  type BoldPaymentRow,
} from './src/db/boldPayments.ts';
import { isSqlConfigured } from './src/db/index.ts';
import { PRIMARY_ADMIN_EMAIL } from './src/db/users.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  createAdminGuard,
  extractBearerToken,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { createEmpresaChatRouter } from './src/server/empresaChatRoutes.ts';
import {
  getResendDiagnostics,
  isResendConfigured,
  notifyActivityInBackground,
  sendActivitySummaryEmail,
  type ActivityEventType,
} from './src/server/resendNotifier.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

interface SessionRecord {
  expiresAt: number;
}

const activeSessions = new Map<string, SessionRecord>();
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

// Per-IP brute-force protection for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const TIMEZONE_REGEX = /^[A-Za-z0-9_/+.-]{1,64}$/;
const LOCALE_REGEX = /^[A-Za-z0-9_-]{2,20}$/;
const SCREEN_REGEX = /^[0-9]{2,5}x[0-9]{2,5}$/;
const GEO_COORD_REGEX = /^-?[0-9]{1,2}\.[0-9]{1,5},\s*-?[0-9]{1,3}\.[0-9]{1,5}$/;
const MAX_BULK_ROWS = 500;

const TIMEZONE_LOCATION_MAP: Record<string, string> = {
  'America/Bogota': 'Colombia (Bogotá / Hora local)',
  'America/Lima': 'Perú (Lima / Hora local)',
  'America/Guayaquil': 'Ecuador (Guayaquil / Hora local)',
  'America/Caracas': 'Venezuela (Caracas / Hora local)',
  'America/Panama': 'Panamá (Hora local)',
  'America/Mexico_City': 'México (Ciudad de México / Hora local)',
  'America/Santiago': 'Chile (Santiago / Hora local)',
  'America/Argentina/Buenos_Aires': 'Argentina (Buenos Aires / Hora local)',
  'America/New_York': 'Estados Unidos (Este / Hora local)',
  'America/Los_Angeles': 'Estados Unidos (Pacífico / Hora local)',
  'Europe/Madrid': 'España (Madrid / Hora local)',
};

function sanitizeHeaderValue(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim().slice(0, maxLen);
}

function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const cfIp = req.headers['cf-connecting-ip'];
  const realIp = req.headers['x-real-ip'];

  let raw = '';
  if (typeof xff === 'string' && xff.trim()) {
    raw = xff.split(',')[0].trim();
  } else if (Array.isArray(xff) && xff.length > 0) {
    raw = xff[0].split(',')[0].trim();
  } else if (typeof cfIp === 'string' && cfIp.trim()) {
    raw = cfIp.trim();
  } else if (typeof realIp === 'string' && realIp.trim()) {
    raw = realIp.trim();
  } else {
    raw = req.socket?.remoteAddress || req.ip || '';
  }

  const normalized = raw.replace(/^::ffff:/i, '').trim();
  return sanitizeHeaderValue(normalized || 'No disponible', 80);
}

function parseDeviceInfo(userAgent: string): string {
  const ua = userAgent || '';
  let browser = 'Navegador desconocido';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Sistema desconocido';
  if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let formFactor = 'Escritorio';
  if (/iPad|Tablet/i.test(ua)) formFactor = 'Tablet';
  else if (/Mobile|Android|iPhone/i.test(ua)) formFactor = 'Móvil';

  return `${browser} · ${os} (${formFactor})`;
}

function deriveLocationFromTimezone(tz: string): string {
  if (!tz) return '';
  if (TIMEZONE_LOCATION_MAP[tz]) return TIMEZONE_LOCATION_MAP[tz];
  const parts = tz.split('/');
  if (parts.length >= 2) {
    const city = parts[parts.length - 1].replace(/_/g, ' ');
    const region = parts[0].replace(/_/g, ' ');
    return `${city}, ${region} (zona horaria)`;
  }
  return tz;
}

function extractAuditContext(req: Request) {
  const ipAddress = extractClientIp(req);
  const userAgent = sanitizeHeaderValue(req.headers['user-agent'], 300);
  const deviceInfo = parseDeviceInfo(userAgent);

  const rawTz = sanitizeHeaderValue(req.headers['x-audit-timezone'], 64);
  const timezone = TIMEZONE_REGEX.test(rawTz) ? rawTz : '';

  const rawLocaleHeader = sanitizeHeaderValue(req.headers['x-audit-locale'], 20);
  const acceptLang = sanitizeHeaderValue(req.headers['accept-language'], 60)
    .split(',')[0]
    ?.split(';')[0]
    ?.trim();
  const localeCandidate = rawLocaleHeader || acceptLang || '';
  const locale = LOCALE_REGEX.test(localeCandidate) ? localeCandidate : '';

  const rawScreen = sanitizeHeaderValue(req.headers['x-audit-screen'], 30);
  const screenInfo = SCREEN_REGEX.test(rawScreen) ? rawScreen : '';

  const rawGeo = sanitizeHeaderValue(req.headers['x-audit-geo'], 60);
  const validGeo = GEO_COORD_REGEX.test(rawGeo) ? rawGeo : '';

  // Read trusted proxy geolocation headers when provided by Cloud Run / Google Frontend / Cloudflare
  const city =
    sanitizeHeaderValue(req.headers['x-appengine-city'], 60) ||
    sanitizeHeaderValue(req.headers['cf-ipcity'], 60) ||
    sanitizeHeaderValue(req.headers['x-vercel-ip-city'], 60);
  const region =
    sanitizeHeaderValue(req.headers['x-appengine-region'], 60) ||
    sanitizeHeaderValue(req.headers['cf-region'], 60) ||
    sanitizeHeaderValue(req.headers['x-vercel-ip-country-region'], 60);
  const country =
    sanitizeHeaderValue(req.headers['x-appengine-country'], 40) ||
    sanitizeHeaderValue(req.headers['cf-ipcountry'], 40) ||
    sanitizeHeaderValue(req.headers['x-vercel-ip-country'], 40);

  const proxyParts = [city, region, country].filter(
    (part) => part && part.toLowerCase() !== 'zz' && part.toLowerCase() !== 'unknown'
  );
  const proxyLocation = proxyParts.join(', ');

  let location = '';
  if (proxyLocation && validGeo) {
    location = `${proxyLocation} · GPS (${validGeo})`;
  } else if (validGeo) {
    const tzHint = deriveLocationFromTimezone(timezone);
    location = tzHint ? `GPS (${validGeo}) · ${tzHint}` : `GPS (${validGeo})`;
  } else if (proxyLocation) {
    location = proxyLocation;
  } else {
    location = deriveLocationFromTimezone(timezone) || 'No determinada';
  }

  const requestMethod = sanitizeHeaderValue(`${req.method} ${req.path}`, 120);

  return {
    ipAddress,
    location,
    deviceInfo,
    userAgent,
    timezone: timezone || 'No disponible',
    locale: locale || 'No disponible',
    screenInfo: screenInfo || 'No disponible',
    requestMethod,
  };
}

function scryptDigest(value: string, salt: string): Buffer {
  return crypto.scryptSync(value, salt, 32);
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqualStrings(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(a), sha256Digest(b));
}

const DEFAULT_ADMIN_PANEL_USERNAME = (process.env.DEFAULT_PANEL_USER || '902050377').trim();
const DEFAULT_ADMIN_PANEL_PASSWORD = (process.env.DEFAULT_PANEL_PASS || '902050377').trim();

function hasEnvCredentials(): boolean {
  return Boolean(process.env.ADMIN_USERNAME?.trim() && process.env.ADMIN_PASSWORD?.trim());
}

async function isAdminConfigured(): Promise<boolean> {
  if (hasEnvCredentials()) return true;
  if (DEFAULT_ADMIN_PANEL_USERNAME && DEFAULT_ADMIN_PANEL_PASSWORD) return true;
  const stored = await getStoredAdminCredentials();
  return stored !== null;
}

async function verifyCredentials(username: string, password: string): Promise<boolean> {
  if (hasEnvCredentials()) {
    const envUser = process.env.ADMIN_USERNAME!.trim();
    const envPass = process.env.ADMIN_PASSWORD!.trim();
    const userOk = safeEqualStrings(username, envUser);
    const passOk = safeEqualStrings(password, envPass);
    return userOk && passOk;
  }

  if (
    safeEqualStrings(username, DEFAULT_ADMIN_PANEL_USERNAME) &&
    safeEqualStrings(password, DEFAULT_ADMIN_PANEL_PASSWORD)
  ) {
    return true;
  }

  const stored = await getStoredAdminCredentials();
  if (!stored) return false;

  const userBuf = scryptDigest(username, stored.salt);
  const passBuf = scryptDigest(password, stored.salt);
  const expectedUser = Buffer.from(stored.usernameHash, 'hex');
  const expectedPass = Buffer.from(stored.passwordHash, 'hex');

  if (userBuf.length !== expectedUser.length || passBuf.length !== expectedPass.length) {
    return false;
  }

  const userOk = crypto.timingSafeEqual(userBuf, expectedUser);
  const passOk = crypto.timingSafeEqual(passBuf, expectedPass);
  return userOk && passOk;
}

async function verifyBoldDeletePassword(rawPassword: string): Promise<boolean> {
  const password = rawPassword.trim();
  if (!password) return false;

  const dedicatedSecret = (
    process.env.ADMIN_HISTORY_DELETE_PASSWORD?.trim() ||
    process.env.BOLD_DELETE_PASSWORD?.trim() ||
    ''
  ).trim();
  if (dedicatedSecret) {
    return safeEqualStrings(password, dedicatedSecret);
  }

  if (DEFAULT_ADMIN_PANEL_PASSWORD && safeEqualStrings(password, DEFAULT_ADMIN_PANEL_PASSWORD)) {
    return true;
  }

  return false;
}

function createSessionToken(): string {
  const now = Date.now();
  for (const [token, record] of activeSessions.entries()) {
    if (record.expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { expiresAt: now + SESSION_TTL_MS });
  return token;
}

function isValidSessionToken(token: string): boolean {
  const record = activeSessions.get(token);
  if (!record) return false;
  if (record.expiresAt <= Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

async function isAuthenticatedAdminRequest(req: Request): Promise<boolean> {
  const token = extractBearerToken(req);
  if (!token) return false;
  if (isValidSessionToken(token)) return true;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email?.trim().toLowerCase() ?? '';
    return decoded.email_verified === true && email === PRIMARY_ADMIN_EMAIL;
  } catch {
    return false;
  }
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function validateHttpsUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length < 8 || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function parsePaidFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    normalized === 'si' ||
    normalized === 'pagado' ||
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'yes'
  );
}

function formatActorLabel(req: AuthRequest): string {
  if (req.user?.email) return req.user.email;
  return req.adminActor || 'Administrador';
}

function serializePayment(row: {
  cedula: string;
  reference: string;
  amount: string;
  concept: string;
  isPaid: boolean;
  hasDueDate: boolean;
  dueDate: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    cedula: row.cedula,
    reference: row.reference,
    amount: row.amount,
    concept: row.concept,
    isPaid: row.isPaid,
    hasDueDate: row.hasDueDate,
    dueDate: row.dueDate,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializePazYSalvo(row: {
  id: number;
  registrationNumber: string;
  name: string;
  description: string;
  downloadUrl: string;
  isPublished: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    registrationNumber: row.registrationNumber,
    name: row.name,
    description: row.description,
    downloadUrl: row.downloadUrl,
    isPublished: row.isPublished,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeAuditLog(row: {
  id: number;
  action: string;
  module: string;
  targetKey: string;
  actor: string;
  summary: string;
  details: string;
  ipAddress: string;
  location: string;
  deviceInfo: string;
  userAgent: string;
  timezone: string;
  locale: string;
  screenInfo: string;
  requestMethod: string;
  createdAt: Date;
}) {
  return {
    id: row.id,
    action: row.action,
    module: row.module,
    targetKey: row.targetKey,
    actor: row.actor,
    summary: row.summary,
    details: row.details,
    ipAddress: row.ipAddress,
    location: row.location,
    deviceInfo: row.deviceInfo,
    userAgent: row.userAgent,
    timezone: row.timezone,
    locale: row.locale,
    screenInfo: row.screenInfo,
    requestMethod: row.requestMethod,
    createdAt: row.createdAt.toISOString(),
  };
}

const BOLD_LINK_API_URL = 'https://integrations.api.bold.co/online/link/v1';
const BOLD_PAYMENT_METHODS_URL = 'https://integrations.api.bold.co/online/link/v1/payment_methods';
const BOLD_ONLINE_API_URL = 'https://api.online.payments.bold.co';
const BOLD_PAYMENT_VOUCHER_URL = 'https://payments.api.bold.co/v2/payment-voucher';
const INVOICE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const boldLinkAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_BOLD_LINK_ATTEMPTS = 25;
const BOLD_LINK_WINDOW_MS = 10 * 60 * 1000;

interface ResolvedBoldCredentials {
  apiKey: string;
  secretKey: string;
  webhookSecret: string;
  keysSwapped: boolean;
  detectedIdentitySlot: 'BOLD_API_KEY' | 'BOLD_SECRET_KEY' | 'BOLD_WEBHOOK_SECRET' | null;
  verifiedWithBold: boolean;
  buttonReady: boolean;
  apiScope: 'link_and_online' | 'boton_only' | 'online_api_only' | 'unconfigured';
  paymentMethodsCount: number;
  lastError: string;
  keyLengths: {
    apiKey: number;
    secretKey: number;
    webhookSecret: number;
  };
  diagnostics: {
    apiEqualsSecret: boolean;
    webhookLooksLikeUrl: boolean;
    probeStatuses: {
      apiKey: number;
      secretKey: number;
      webhookSecret: number;
    };
  };
}

let boldCredsCache: {
  fingerprint: string;
  expiresAt: number;
  value: ResolvedBoldCredentials;
} | null = null;

function normalizeBoldSecretValue(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  // Strip accidental surrounding quotes copied from docs or .env files
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  // Strip accidental Authorization header prefix
  val = val.replace(/^(?:Authorization\s*:\s*)?(?:x-api-key|bearer)\s+/i, '').trim();
  return val;
}

async function probeBoldIdentityKey(candidateKey: string): Promise<{
  ok: boolean;
  status: number;
  methodsCount: number;
  scope: 'link_and_online' | 'boton_only' | 'online_api_only' | null;
  detail: string;
}> {
  if (!candidateKey || /^https?:\/\//i.test(candidateKey)) {
    return { ok: false, status: 0, methodsCount: 0, scope: null, detail: '' };
  }
  try {
    const res = await fetch(BOLD_PAYMENT_METHODS_URL, {
      method: 'GET',
      headers: {
        Authorization: `x-api-key ${candidateKey}`,
      },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as {
        payload?: { payment_methods?: Record<string, unknown> | unknown[] };
      } | null;
      const pm = json?.payload?.payment_methods;
      const methodsCount = Array.isArray(pm)
        ? pm.length
        : pm && typeof pm === 'object'
        ? Object.keys(pm).length
        : 0;
      return { ok: true, status: res.status, methodsCount, scope: 'link_and_online', detail: '' };
    }

    const rawText = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(rawText) as { message?: string; Message?: string; errors?: unknown };
      detail =
        typeof parsed.message === 'string'
          ? parsed.message
          : typeof parsed.Message === 'string'
          ? parsed.Message
          : Array.isArray(parsed.errors)
          ? JSON.stringify(parsed.errors)
          : rawText;
    } catch {
      detail = rawText;
    }

    // If Link API (integrations.api.bold.co) returns 403, probe Botón Voucher API
    // (payments.api.bold.co) FIRST, then API de Pagos en Línea (api.online.payments.bold.co).
    // Keys created exclusively for "API de Pagos en Línea" pass api.online.payments.bold.co
    // but return 403 on payments.api.bold.co (which boldPaymentButton.js requires).
    if (res.status === 403) {
      let voucherStatus = 0;
      try {
        const voucherRes = await fetch(`${BOLD_PAYMENT_VOUCHER_URL}/ULEP-PROBE-0`, {
          method: 'GET',
          headers: {
            Authorization: `x-api-key ${candidateKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4000),
        });
        voucherStatus = voucherRes.status;
        if (voucherStatus !== 401 && voucherStatus !== 403) {
          return {
            ok: true,
            status: voucherStatus,
            methodsCount: 5,
            scope: 'boton_only',
            detail: '',
          };
        }
      } catch {
        // Ignore transient voucher probe error
      }

      try {
        const onlineRes = await fetch(`${BOLD_ONLINE_API_URL}/v1/payment-intent/ULEP-PROBE-0`, {
          method: 'GET',
          headers: {
            Authorization: `x-api-key ${candidateKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4000),
        });
        if (onlineRes.status !== 401 && onlineRes.status !== 403) {
          const isOnlineOnly = voucherStatus === 403 || voucherStatus === 401;
          return {
            ok: !isOnlineOnly,
            status: isOnlineOnly ? voucherStatus : onlineRes.status,
            methodsCount: isOnlineOnly ? 0 : 5,
            scope: isOnlineOnly ? 'online_api_only' : 'boton_only',
            detail: isOnlineOnly
              ? 'La llave corresponde a API de Pagos en Línea y no tiene permiso para Botón de Pagos (payments.api.bold.co).'
              : '',
          };
        }
      } catch {
        // Ignore transient online API probe error
      }
    }

    return {
      ok: false,
      status: res.status,
      methodsCount: 0,
      scope: null,
      detail: detail.replace(/\s+/g, ' ').trim().slice(0, 180),
    };
  } catch {
    return { ok: false, status: 0, methodsCount: 0, scope: null, detail: 'network_error' };
  }
}

function readRawBoldEnvVars() {
  const rawApiKey = normalizeBoldSecretValue(
    process.env.BOLD_API_KEY ||
      process.env.BOLD_IDENTITY_KEY ||
      process.env.BOLD_PUBLIC_API_KEY ||
      process.env.BOLD_PUBLIC_KEY ||
      process.env.VITE_BOLD_API_KEY
  );
  const rawSecretKey = normalizeBoldSecretValue(
    process.env.BOLD_SECRET_KEY || process.env.BOLD_INTEGRITY_KEY || process.env.BOLD_SECRET
  );
  const rawWebhookSecret = normalizeBoldSecretValue(process.env.BOLD_WEBHOOK_SECRET);
  return { rawApiKey, rawSecretKey, rawWebhookSecret };
}

async function resolveBoldCredentials(
  forceRefresh = false,
  skipExternalProbe = false
): Promise<ResolvedBoldCredentials> {
  const { rawApiKey, rawSecretKey, rawWebhookSecret } = readRawBoldEnvVars();
  const keyLengths = {
    apiKey: rawApiKey.length,
    secretKey: rawSecretKey.length,
    webhookSecret: rawWebhookSecret.length,
  };
  const apiEqualsSecret = Boolean(rawApiKey && rawSecretKey && rawApiKey === rawSecretKey);
  const webhookLooksLikeUrl = /^https?:\/\//i.test(rawWebhookSecret);
  const fingerprint = `${rawApiKey.length}:${rawSecretKey.length}:${rawWebhookSecret.length}:${rawApiKey.slice(0, 4)}:${rawSecretKey.slice(0, 4)}:${rawWebhookSecret.slice(0, 4)}`;

  if (
    !forceRefresh &&
    boldCredsCache &&
    boldCredsCache.fingerprint === fingerprint &&
    boldCredsCache.expiresAt > Date.now()
  ) {
    return boldCredsCache.value;
  }

  const effectiveWebhookSecret = webhookLooksLikeUrl ? '' : rawWebhookSecret;
  const hasButtonPair = Boolean(rawApiKey && rawSecretKey && !apiEqualsSecret);
  let resolved: ResolvedBoldCredentials = {
    apiKey: rawApiKey,
    secretKey: rawSecretKey,
    webhookSecret: effectiveWebhookSecret,
    keysSwapped: false,
    detectedIdentitySlot: null,
    verifiedWithBold: false,
    buttonReady: hasButtonPair,
    apiScope: hasButtonPair ? 'boton_only' : 'unconfigured',
    paymentMethodsCount: 0,
    lastError: '',
    keyLengths,
    diagnostics: {
      apiEqualsSecret,
      webhookLooksLikeUrl,
      probeStatuses: { apiKey: 0, secretKey: 0, webhookSecret: 0 },
    },
  };

  if (!rawApiKey && !rawSecretKey && !effectiveWebhookSecret) {
    resolved.lastError = 'Faltan BOLD_API_KEY y BOLD_SECRET_KEY en el servidor.';
    return resolved;
  }

  // Botón de Pagos does not require Bold's API Link permission (which often returns HTTP 403 on
  // sandbox or Botón-only accounts), so skip external probing when both keys are already set.
  if (skipExternalProbe && hasButtonPair) {
    return resolved;
  }

  // 1. Probe BOLD_API_KEY first against Bold's APIs
  const primaryProbe = await probeBoldIdentityKey(rawApiKey);
  resolved.diagnostics.probeStatuses.apiKey = primaryProbe.status;
  if (primaryProbe.ok) {
    resolved = {
      ...resolved,
      apiKey: rawApiKey,
      secretKey: rawSecretKey,
      webhookSecret: effectiveWebhookSecret,
      keysSwapped: false,
      detectedIdentitySlot: 'BOLD_API_KEY',
      verifiedWithBold: true,
      buttonReady: Boolean(rawApiKey && rawSecretKey && !apiEqualsSecret),
      apiScope: primaryProbe.scope ?? 'link_and_online',
      paymentMethodsCount: primaryProbe.methodsCount,
      lastError: '',
    };
  } else {
    // 2. Check if BOLD_API_KEY and BOLD_SECRET_KEY were swapped
    const secretProbe =
      rawSecretKey && rawSecretKey !== rawApiKey
        ? await probeBoldIdentityKey(rawSecretKey)
        : { ok: false, status: primaryProbe.status, methodsCount: 0, scope: null, detail: '' };
    resolved.diagnostics.probeStatuses.secretKey = secretProbe.status;

    if (secretProbe.ok) {
      console.warn(
        '[Bold] Detectado intercambio entre BOLD_API_KEY y BOLD_SECRET_KEY. Corrigiendo automáticamente en memoria.'
      );
      resolved = {
        ...resolved,
        apiKey: rawSecretKey,
        secretKey: rawApiKey,
        webhookSecret: effectiveWebhookSecret,
        keysSwapped: true,
        detectedIdentitySlot: 'BOLD_SECRET_KEY',
        verifiedWithBold: true,
        buttonReady: Boolean(rawApiKey && rawSecretKey && !apiEqualsSecret),
        apiScope: secretProbe.scope ?? 'link_and_online',
        paymentMethodsCount: secretProbe.methodsCount,
        lastError: '',
      };
    } else {
      // 3. Check if the Identity key was accidentally placed in BOLD_WEBHOOK_SECRET
      const webhookProbe =
        effectiveWebhookSecret &&
        effectiveWebhookSecret !== rawApiKey &&
        effectiveWebhookSecret !== rawSecretKey
          ? await probeBoldIdentityKey(effectiveWebhookSecret)
          : { ok: false, status: 0, methodsCount: 0, scope: null, detail: '' };
      resolved.diagnostics.probeStatuses.webhookSecret = webhookProbe.status;

      if (webhookProbe.ok) {
        console.warn(
          '[Bold] Detectada Llave de identidad en BOLD_WEBHOOK_SECRET. Corrigiendo automáticamente en memoria.'
        );
        const inferredSecret =
          rawSecretKey.length === 22
            ? rawSecretKey
            : rawApiKey.length === 22
            ? rawApiKey
            : rawSecretKey || rawApiKey;
        const inferredWebhook =
          inferredSecret === rawSecretKey ? rawApiKey || rawSecretKey : rawSecretKey || rawApiKey;
        resolved = {
          ...resolved,
          apiKey: effectiveWebhookSecret,
          secretKey: inferredSecret,
          webhookSecret: inferredWebhook,
          keysSwapped: true,
          detectedIdentitySlot: 'BOLD_WEBHOOK_SECRET',
          verifiedWithBold: true,
          buttonReady: Boolean(effectiveWebhookSecret && inferredSecret && effectiveWebhookSecret !== inferredSecret),
          apiScope: webhookProbe.scope ?? 'link_and_online',
          paymentMethodsCount: webhookProbe.methodsCount,
          lastError: '',
        };
      } else if (apiEqualsSecret) {
        resolved.buttonReady = false;
        resolved.lastError =
          'BOLD_API_KEY y BOLD_SECRET_KEY tienen la misma llave pegada. Reemplaza BOLD_API_KEY por tu Llave de identidad (~43 caracteres) del panel de Bold.';
      } else if (primaryProbe.scope === 'online_api_only') {
        resolved.buttonReady = false;
        resolved.apiScope = 'online_api_only';
        resolved.lastError =
          'La llave configurada en BOLD_API_KEY pertenece a "API de Pagos en Línea" y Bold la rechaza (HTTP 403) en el Botón de Pagos. Reemplaza BOLD_API_KEY y BOLD_SECRET_KEY por las llaves de "Botón de pagos" desde tu panel de Bold.';
      } else if (hasButtonPair) {
        // Bold Botón de Pagos uses SHA-256(orderId + amount + currency + secretKey) locally;
        // Bold accounts without Link API / REST status API return 403 on REST probes while Botón works.
        resolved.buttonReady = true;
        resolved.apiScope = 'boton_only';
        resolved.lastError = '';
      } else {
        const status = primaryProbe.status || secretProbe.status || webhookProbe.status;
        const detail = primaryProbe.detail || secretProbe.detail || webhookProbe.detail;
        resolved.lastError = `Bold rechazó la Llave de identidad (HTTP ${status || 'sin respuesta'}${detail ? `: ${detail}` : ''}).`;
      }
    }
  }

  boldCredsCache = {
    fingerprint,
    expiresAt: Date.now() + (resolved.verifiedWithBold ? 10 * 60 * 1000 : 30 * 1000),
    value: resolved,
  };
  return resolved;
}

function checkBoldLinkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = boldLinkAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    boldLinkAttempts.set(ip, { count: 1, resetAt: now + BOLD_LINK_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_BOLD_LINK_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

function parseCopAmount(rawAmount: string): number {
  const trimmed = rawAmount.trim();
  if (!trimmed) return 0;
  // Strip trailing decimals like ",00" or ".00" while keeping Colombian thousand separators
  const withoutTrailingDecimals = trimmed.replace(/[.,]\d{2}(?=\s*(?:cop)?$)/i, '');
  const digitsOnly = withoutTrailingDecimals.replace(/\D/g, '');
  if (!digitsOnly) return 0;
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return 0;
  return parsed;
}

function isAllowedBoldCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'bold.co' || host.endsWith('.bold.co');
  } catch {
    return false;
  }
}

const DEFAULT_ALLOWED_FRONTEND_ORIGINS = [
  'https://fundacionulep.fun',
  'https://www.fundacionulep.fun',
];

function getAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_FRONTEND_ORIGINS);
  const appUrl = process.env.APP_URL?.trim() || '';
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol === 'https:') {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }
  const rawExtra = process.env.CORS_ALLOWED_ORIGINS?.trim() || '';
  if (rawExtra) {
    for (const entry of rawExtra.split(',')) {
      const candidate = entry.trim().replace(/\/+$/, '');
      if (/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(candidate)) {
        allowed.add(candidate.toLowerCase());
      }
    }
  }
  return allowed;
}

function resolveTrustedRequestOrigin(req: Request): string {
  const rawOrigin = sanitizeHeaderValue(req.headers.origin, 180).replace(/\/+$/, '');
  if (!rawOrigin) return '';
  if (getAllowedCorsOrigins().has(rawOrigin.toLowerCase())) {
    return rawOrigin;
  }
  return '';
}

function resolvePublicOrigin(req: Request): string {
  const trustedOrigin = resolveTrustedRequestOrigin(req);
  if (trustedOrigin) {
    return trustedOrigin;
  }
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && /^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/.*)?$/.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const forwardedProto = sanitizeHeaderValue(req.headers['x-forwarded-proto'], 16)
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  const proto = forwardedProto === 'https' ? 'https' : req.protocol;
  const rawHost = sanitizeHeaderValue(
    req.headers['x-forwarded-host'] || req.headers.host,
    180
  )
    .split(',')[0]
    ?.trim();
  if (!rawHost || !/^[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawHost)) {
    return '';
  }
  return `${proto}://${rawHost}`;
}

let supabaseUnreachableUntil = 0;

function isNetworkUnreachableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = String(e.cause?.code || e.code || '').toUpperCase();
  if (
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ECONNREFUSED' ||
    code === 'UND_ERR_CONNECT_TIMEOUT'
  ) {
    return true;
  }
  const msg = `${e.message || ''} ${e.cause?.message || ''}`;
  return /ENOTFOUND|EAI_AGAIN|fetch failed/i.test(msg);
}

function markServerSupabaseUnreachable(err: unknown): void {
  if (isNetworkUnreachableError(err)) {
    // Pause optional Supabase mirror retries for 10 minutes when host cannot be resolved
    supabaseUnreachableUntil = Date.now() + 10 * 60 * 1000;
  }
}

function getServerSupabaseConfig(): { url: string; serviceKey: string } | null {
  if (Date.now() < supabaseUnreachableUntil) return null;
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    return { url: parsed.origin, serviceKey };
  } catch {
    return null;
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeRefKey(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

function parseUlepOrderId(raw: string): { cedula: string; refSlug: string } | null {
  const clean = raw.trim();
  if (!clean) return null;
  // Format: ULEP-<cedula>-<refSlug>-<suffix>
  const withCedula = /^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$/i.exec(clean);
  if (withCedula) {
    return { cedula: withCedula[1], refSlug: withCedula[2] };
  }
  // Legacy format without cedula: ULEP-<refSlug>-<timestamp>-<hex>
  const legacyMatch = /^ULEP-([A-Za-z0-9_-]+?)-[A-Z0-9]{6,}-[A-F0-9]{6}$/i.exec(clean);
  if (legacyMatch) {
    return { cedula: '', refSlug: legacyMatch[1] };
  }
  return null;
}

interface FallbackBoldLedgerItem {
  id: number;
  paymentLinkId: string;
  checkoutUrl: string;
  invoiceId: string;
  storageMode: string;
  cedula: string;
  reference: string;
  concept: string;
  amountDisplay: string;
  amountCop: number;
  currency: string;
  status: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING';
  eventType: string;
  boldPaymentId: string;
  boldSubject: string;
  paymentMethod: string;
  cardBrand: string;
  webhookEventId: string;
  transactionDate: string;
  firestoreSynced: boolean;
  createdAt: string;
  updatedAt: string;
}

const FALLBACK_LEDGER_PATH = path.join(os.tmpdir(), 'ulep-bold-ledger.json');
let fallbackLedgerLoaded = false;
let fallbackLedgerItems: FallbackBoldLedgerItem[] = [];
let fallbackNextId = 1;

function ensureFallbackLedgerLoaded(): FallbackBoldLedgerItem[] {
  if (fallbackLedgerLoaded) return fallbackLedgerItems;
  fallbackLedgerLoaded = true;
  try {
    if (fs.existsSync(FALLBACK_LEDGER_PATH)) {
      const raw = fs.readFileSync(FALLBACK_LEDGER_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        fallbackLedgerItems = parsed.filter(
          (item): item is FallbackBoldLedgerItem =>
            Boolean(item && typeof item === 'object' && typeof item.id === 'number')
        );
        fallbackNextId =
          fallbackLedgerItems.reduce((max, item) => Math.max(max, item.id), 0) + 1;
      }
    }
  } catch {
    fallbackLedgerItems = [];
  }
  return fallbackLedgerItems;
}

function persistFallbackLedger() {
  try {
    if (fallbackLedgerItems.length > 500) {
      fallbackLedgerItems = fallbackLedgerItems.slice(0, 500);
    }
    fs.writeFileSync(FALLBACK_LEDGER_PATH, JSON.stringify(fallbackLedgerItems), 'utf8');
  } catch {
    // Non-fatal: keep in-memory ledger operational
  }
}

function recordFallbackBoldSession(input: {
  paymentLinkId: string;
  checkoutUrl: string;
  invoiceId: string;
  storageMode: string;
  cedula: string;
  reference: string;
  concept: string;
  amountDisplay: string;
  amountCop: number;
  currency: string;
}): FallbackBoldLedgerItem {
  const items = ensureFallbackLedgerLoaded();
  const nowIso = new Date().toISOString();
  const item: FallbackBoldLedgerItem = {
    id: fallbackNextId++,
    paymentLinkId: input.paymentLinkId.slice(0, 120),
    checkoutUrl: input.checkoutUrl.slice(0, 500),
    invoiceId: input.invoiceId.slice(0, 128),
    storageMode: input.storageMode === 'legacy' ? 'legacy' : 'multi',
    cedula: input.cedula.slice(0, 15),
    reference: input.reference.slice(0, 80),
    concept: input.concept.slice(0, 200),
    amountDisplay: input.amountDisplay.slice(0, 40),
    amountCop: Math.max(0, Math.round(input.amountCop)),
    currency: (input.currency || 'COP').slice(0, 10),
    status: 'PENDING',
    eventType: '',
    boldPaymentId: '',
    boldSubject: '',
    paymentMethod: '',
    cardBrand: '',
    webhookEventId: '',
    transactionDate: '',
    firestoreSynced: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  items.unshift(item);
  persistFallbackLedger();
  return item;
}

function findFallbackBoldByCandidates(candidates: string[]): FallbackBoldLedgerItem | null {
  const items = ensureFallbackLedgerLoaded();
  const cleanList = candidates.map((c) => c.trim()).filter(Boolean);
  const cleanSet = new Set(cleanList);
  if (cleanSet.size === 0) return null;

  // Stage 1: Exact order/payment match only
  for (const item of items) {
    if (
      (item.paymentLinkId && cleanSet.has(item.paymentLinkId)) ||
      (item.boldPaymentId && cleanSet.has(item.boldPaymentId)) ||
      (item.boldSubject && cleanSet.has(item.boldSubject))
    ) {
      return item;
    }
  }

  // Stage 2: Reference fallback ONLY for PENDING rows when no explicit order/link ID is in candidates
  const hasExplicitOrder = cleanList.some(
    (c) => /^ULEP-/i.test(c) || /^DON-ULEP-/i.test(c) || /^LNK_/i.test(c)
  );
  if (!hasExplicitOrder) {
    for (const item of items) {
      if (item.status === 'PENDING' && item.reference && cleanSet.has(item.reference)) {
        return item;
      }
    }
  }
  return null;
}

function upsertFallbackBoldConfirmation(input: {
  candidates: string[];
  invoiceId: string;
  cedula: string;
  reference: string;
  description?: string;
  status: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING';
  eventType: string;
  boldPaymentId: string;
  boldSubject: string;
  paymentMethod: string;
  cardBrand: string;
  webhookEventId: string;
  amountCop: number;
  currency: string;
  transactionDate: string;
  firestoreSynced: boolean;
}): { item: FallbackBoldLedgerItem; duplicate: boolean } {
  const items = ensureFallbackLedgerLoaded();
  if (input.webhookEventId) {
    const dup = items.find((i) => i.webhookEventId === input.webhookEventId);
    if (dup) return { item: dup, duplicate: true };
  }

  const nowIso = new Date().toISOString();
  const cleanEventType = (input.eventType || 'UNKNOWN').trim().toUpperCase();
  const formattedCop =
    input.amountCop > 0 ? `$${Math.round(input.amountCop).toLocaleString('es-CO')}` : '';
  const existing = findFallbackBoldByCandidates(input.candidates);
  if (existing) {
    const isProtectedDowngrade =
      existing.status === 'APPROVED' && input.status !== 'APPROVED' && input.status !== 'VOIDED';
    // Per Bold Webhook docs, VOID_REJECTED means an attempted void failed; keep the prior sale status.
    // Also never downgrade an APPROVED payment on out-of-order PENDING/REJECTED/EXPIRED events.
    if (cleanEventType !== 'VOID_REJECTED' && !isProtectedDowngrade) {
      existing.status = input.status;
    }
    existing.eventType = cleanEventType || existing.eventType;
    existing.boldPaymentId = input.boldPaymentId || existing.boldPaymentId;
    existing.boldSubject = input.boldSubject || existing.boldSubject;
    existing.paymentMethod = input.paymentMethod || existing.paymentMethod;
    existing.cardBrand = input.cardBrand || existing.cardBrand;
    existing.webhookEventId = input.webhookEventId || existing.webhookEventId;
    existing.transactionDate = input.transactionDate || existing.transactionDate || nowIso;
    if (input.invoiceId && !existing.invoiceId) existing.invoiceId = input.invoiceId;
    if (input.cedula && !existing.cedula) existing.cedula = input.cedula;
    if (input.reference && !existing.reference) existing.reference = input.reference;
    if (input.description && !existing.concept) {
      existing.concept = input.description.slice(0, 200);
    }
    if (input.amountCop > 0) {
      existing.amountCop = Math.round(input.amountCop);
      if (!existing.amountDisplay) existing.amountDisplay = formattedCop;
    }
    if (input.firestoreSynced) existing.firestoreSynced = true;
    existing.updatedAt = nowIso;
    persistFallbackLedger();
    return { item: existing, duplicate: false };
  }

  const primaryLinkId =
    input.candidates.find(
      (c) => c.startsWith('ULEP-') || c.startsWith('DON-ULEP-') || c.startsWith('LNK_')
    ) || '';
  const created: FallbackBoldLedgerItem = {
    id: fallbackNextId++,
    paymentLinkId: primaryLinkId.slice(0, 120),
    checkoutUrl: '',
    invoiceId: input.invoiceId.slice(0, 128),
    storageMode: 'multi',
    cedula: input.cedula.slice(0, 15),
    reference: (input.reference || primaryLinkId || input.boldPaymentId).slice(0, 80),
    concept: (input.description || 'Pago recibido vía Webhook Bold').slice(0, 200),
    amountDisplay: formattedCop,
    amountCop: Math.max(0, Math.round(input.amountCop)),
    currency: (input.currency || 'COP').slice(0, 10),
    status: input.status,
    eventType: cleanEventType,
    boldPaymentId: input.boldPaymentId.slice(0, 120),
    boldSubject: input.boldSubject.slice(0, 80),
    paymentMethod: input.paymentMethod.slice(0, 60),
    cardBrand: input.cardBrand.slice(0, 60),
    webhookEventId: input.webhookEventId.slice(0, 120),
    transactionDate: input.transactionDate || nowIso,
    firestoreSynced: input.firestoreSynced,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  items.unshift(created);
  persistFallbackLedger();
  return { item: created, duplicate: false };
}

async function recordBoldSessionInSupabase(input: {
  paymentLinkId: string;
  checkoutUrl: string;
  invoiceId: string;
  storageMode: string;
  cedula: string;
  reference: string;
  concept: string;
  amountDisplay: string;
  amountCop: number;
  currency: string;
}): Promise<void> {
  const sb = getServerSupabaseConfig();
  if (!sb) return;
  try {
    const res = await fetch(`${sb.url}/rest/v1/bold_payments`, {
      method: 'POST',
      headers: {
        apikey: sb.serviceKey,
        Authorization: `Bearer ${sb.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payment_link_id: input.paymentLinkId.slice(0, 120),
        checkout_url: input.checkoutUrl.slice(0, 500),
        invoice_id: input.invoiceId.slice(0, 128),
        storage_mode: input.storageMode === 'legacy' ? 'legacy' : 'multi',
        cedula: input.cedula.slice(0, 15),
        reference: input.reference.slice(0, 80),
        concept: input.concept.slice(0, 200),
        amount_display: input.amountDisplay.slice(0, 40),
        amount_cop: String(Math.max(0, Math.round(input.amountCop))),
        currency: (input.currency || 'COP').slice(0, 10),
        status: 'PENDING',
        firestore_synced: false,
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      console.warn('Supabase pending Bold session log HTTP', res.status);
    }
  } catch (err) {
    markServerSupabaseUnreachable(err);
  }
}

function quotePostgrestFilterVal(raw: string): string {
  return encodeURIComponent(
    `"${raw.replace(/[\r\n\0]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  );
}

async function findPendingBoldSessionInSupabase(
  candidates: string[]
): Promise<{
  id: number;
  invoiceId: string;
  cedula: string;
  reference: string;
  status: string;
  amountDisplay: string;
  amountCop: number;
  paymentMethod: string;
  transactionDate: string;
  firestoreSynced: boolean;
} | null> {
  const sb = getServerSupabaseConfig();
  const cleanCandidates = Array.from(
    new Set(candidates.map((c) => c.trim().slice(0, 120)).filter((c) => c.length >= 2))
  );
  if (!sb || cleanCandidates.length === 0) return null;

  const querySupabaseBoldRow = async (orClauses: string[], onlyPending: boolean) => {
    const statusFilter = onlyPending ? '&status=eq.PENDING' : '';
    const queryUrl = `${sb.url}/rest/v1/bold_payments?select=id,invoice_id,cedula,reference,status,amount_display,amount_cop,payment_method,transaction_date,firestore_synced${statusFilter}&or=(${orClauses.join(
      ','
    )})&order=created_at.desc&limit=1`;
    const res = await fetch(queryUrl, {
      headers: {
        apikey: sb.serviceKey,
        Authorization: `Bearer ${sb.serviceKey}`,
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const rows = (await res.json().catch(() => null)) as
      | {
          id?: number;
          invoice_id?: string;
          cedula?: string;
          reference?: string;
          status?: string;
          amount_display?: string;
          amount_cop?: string;
          payment_method?: string;
          transaction_date?: string;
          firestore_synced?: boolean;
        }[]
      | null;
    const match = Array.isArray(rows) ? rows[0] : undefined;
    if (!match || typeof match.id !== 'number') return null;
    return {
      id: match.id,
      invoiceId: String(match.invoice_id ?? ''),
      cedula: String(match.cedula ?? ''),
      reference: String(match.reference ?? ''),
      status: String(match.status ?? 'PENDING'),
      amountDisplay: String(match.amount_display ?? ''),
      amountCop: Number(match.amount_cop) || 0,
      paymentMethod: String(match.payment_method ?? ''),
      transactionDate: String(match.transaction_date ?? ''),
      firestoreSynced: Boolean(match.firestore_synced),
    };
  };

  try {
    // Stage 1: Exact order/payment match only (payment_link_id / bold_payment_id)
    const exactClauses: string[] = [];
    for (const candidate of cleanCandidates.slice(0, 6)) {
      const quoted = quotePostgrestFilterVal(candidate);
      exactClauses.push(`payment_link_id.eq.${quoted}`, `bold_payment_id.eq.${quoted}`);
    }
    const exactMatch = await querySupabaseBoldRow(exactClauses, false);
    if (exactMatch) return exactMatch;

    // Stage 2: Reference fallback ONLY for PENDING rows when no explicit order/link ID exists
    const hasExplicitOrder = cleanCandidates.some(
      (c) => /^ULEP-/i.test(c) || /^DON-ULEP-/i.test(c) || /^LNK_/i.test(c)
    );
    if (!hasExplicitOrder) {
      const refClauses = cleanCandidates
        .slice(0, 5)
        .map((c) => `reference.eq.${quotePostgrestFilterVal(c)}`);
      return await querySupabaseBoldRow(refClauses, true);
    }
    return null;
  } catch (err) {
    markServerSupabaseUnreachable(err);
    return null;
  }
}

async function markInvoicePaidInSupabase(params: {
  invoiceId: string;
  cedula: string;
  reference: string;
  amountCop: number;
  updatedBy: string;
}): Promise<{
  updated: boolean;
  matchedInvoiceId: string;
  matchedCedula: string;
  matchedReference: string;
}> {
  const sb = getServerSupabaseConfig();
  if (!sb) {
    return {
      updated: false,
      matchedInvoiceId: params.invoiceId,
      matchedCedula: params.cedula,
      matchedReference: params.reference,
    };
  }

  const patchById = async (
    uuid: string
  ): Promise<{ updated: boolean; cedula?: string; reference?: string }> => {
    const res = await fetch(
      `${sb.url}/rest/v1/payments?id=eq.${encodeURIComponent(uuid)}`,
      {
        method: 'PATCH',
        headers: {
          apikey: sb.serviceKey,
          Authorization: `Bearer ${sb.serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ is_paid: true, updated_by: params.updatedBy }),
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return { updated: false };
    const rows = (await res.json().catch(() => [])) as {
      id?: string;
      cedula?: string;
      reference?: string;
    }[];
    if (Array.isArray(rows) && rows.length > 0) {
      return {
        updated: true,
        cedula: String(rows[0].cedula ?? ''),
        reference: String(rows[0].reference ?? ''),
      };
    }
    return { updated: false };
  };

  try {
    // 1. Direct UUID match when invoiceId is a valid Supabase UUID
    if (UUID_REGEX.test(params.invoiceId)) {
      const direct = await patchById(params.invoiceId);
      if (direct.updated) {
        return {
          updated: true,
          matchedInvoiceId: params.invoiceId,
          matchedCedula: direct.cedula || params.cedula,
          matchedReference: direct.reference || params.reference,
        };
      }
    }

    // 2. Match by cedula + reference (exact, slug-normalized, exact amount, or single unpaid)
    if (params.cedula && CEDULA_REGEX.test(params.cedula)) {
      const listRes = await fetch(
        `${sb.url}/rest/v1/payments?select=id,cedula,reference,amount,is_paid&cedula=eq.${encodeURIComponent(
          params.cedula
        )}&order=updated_at.desc&limit=50`,
        {
          headers: {
            apikey: sb.serviceKey,
            Authorization: `Bearer ${sb.serviceKey}`,
          },
          signal: AbortSignal.timeout(6000),
        }
      );
      if (listRes.ok) {
        const rows = (await listRes.json().catch(() => [])) as {
          id?: string;
          cedula?: string;
          reference?: string;
          amount?: string;
          is_paid?: boolean;
        }[];
        const targetLower = params.reference.trim().toLowerCase();
        const targetSlug = normalizeRefKey(params.reference);

        let match = rows.find(
          (r) =>
            typeof r.id === 'string' &&
            r.reference &&
            r.reference.trim().toLowerCase() === targetLower
        );
        if (!match && targetSlug) {
          match = rows.find((r) => {
            if (typeof r.id !== 'string' || !r.reference) return false;
            const rSlug = normalizeRefKey(r.reference);
            if (!rSlug) return false;
            if (rSlug === targetSlug) return true;
            // Bold orderId truncates refSlug to 18 chars: only allow prefix match for >= 16 chars
            return targetSlug.length >= 16 && rSlug.startsWith(targetSlug);
          });
        }
        if (!match && params.amountCop >= 1000) {
          const unpaidByAmount = rows.filter(
            (r) =>
              typeof r.id === 'string' &&
              !r.is_paid &&
              parseCopAmount(String(r.amount ?? '')) === params.amountCop
          );
          if (unpaidByAmount.length === 1) {
            match = unpaidByAmount[0];
          }
        }
        if (!match && (!targetSlug || targetSlug.length < 4)) {
          const singleUnpaid = rows.filter((r) => typeof r.id === 'string' && !r.is_paid);
          if (singleUnpaid.length === 1) {
            match = singleUnpaid[0];
          }
        }

        if (match?.id) {
          if (match.is_paid) {
            return {
              updated: true,
              matchedInvoiceId: match.id,
              matchedCedula: String(match.cedula ?? params.cedula),
              matchedReference: String(match.reference ?? params.reference),
            };
          }
          const patched = await patchById(match.id);
          if (patched.updated) {
            return {
              updated: true,
              matchedInvoiceId: match.id,
              matchedCedula: patched.cedula || String(match.cedula ?? params.cedula),
              matchedReference: patched.reference || String(match.reference ?? params.reference),
            };
          }
        }
      }
    }

    // 3. Reference-only fallback across unpaid invoices when cedula was absent from the webhook
    const targetLower = params.reference.trim().toLowerCase();
    const targetSlug = normalizeRefKey(params.reference);
    if (targetLower || targetSlug.length >= 4) {
      const unpaidRes = await fetch(
        `${sb.url}/rest/v1/payments?select=id,cedula,reference,is_paid&is_paid=eq.false&order=updated_at.desc&limit=200`,
        {
          headers: {
            apikey: sb.serviceKey,
            Authorization: `Bearer ${sb.serviceKey}`,
          },
          signal: AbortSignal.timeout(6000),
        }
      );
      if (unpaidRes.ok) {
        const unpaidRows = (await unpaidRes.json().catch(() => [])) as {
          id?: string;
          cedula?: string;
          reference?: string;
          is_paid?: boolean;
        }[];
        const exactMatches = unpaidRows.filter(
          (r) =>
            typeof r.id === 'string' &&
            r.reference &&
            r.reference.trim().toLowerCase() === targetLower
        );
        const matchedList =
          exactMatches.length > 0
            ? exactMatches
            : targetSlug.length >= 4
              ? unpaidRows.filter(
                  (r) =>
                    typeof r.id === 'string' &&
                    r.reference &&
                    normalizeRefKey(r.reference) === targetSlug
                )
              : [];

        const chosen = matchedList.length === 1 ? matchedList[0] : undefined;
        const chosenId = chosen?.id;
        if (chosen && chosenId) {
          const patched = await patchById(chosenId);
          if (patched.updated) {
            return {
              updated: true,
              matchedInvoiceId: chosenId,
              matchedCedula: patched.cedula || String(chosen.cedula ?? params.cedula),
              matchedReference: patched.reference || String(chosen.reference ?? params.reference),
            };
          }
        }
      }
    }
  } catch (err) {
    markServerSupabaseUnreachable(err);
  }

  return {
    updated: false,
    matchedInvoiceId: params.invoiceId,
    matchedCedula: params.cedula,
    matchedReference: params.reference,
  };
}

async function mirrorConfirmedBoldToSupabase(params: {
  candidates: string[];
  invoiceId?: string;
  cedula?: string;
  reference: string;
  description?: string;
  status: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING';
  eventType: string;
  boldPaymentId: string;
  boldSubject: string;
  paymentMethod: string;
  cardBrand: string;
  webhookEventId: string;
  amountCop: number;
  currency: string;
  transactionDate: string;
  updatedBy: string;
}): Promise<{
  invoiceId: string;
  cedula: string;
  reference: string;
  supabasePaymentUpdated: boolean;
}> {
  const sb = getServerSupabaseConfig();
  const parsedFromOrder =
    params.candidates.map(parseUlepOrderId).find(Boolean) ||
    parseUlepOrderId(params.reference);

  let resolvedInvoiceId = params.invoiceId || '';
  let resolvedCedula = params.cedula || parsedFromOrder?.cedula || '';
  let resolvedReference = params.reference || parsedFromOrder?.refSlug || '';
  let supabasePaymentUpdated = false;

  if (!sb) {
    return {
      invoiceId: resolvedInvoiceId,
      cedula: resolvedCedula,
      reference: resolvedReference,
      supabasePaymentUpdated: false,
    };
  }

  try {
    const pendingMatch = await findPendingBoldSessionInSupabase(params.candidates);
    if (pendingMatch) {
      resolvedInvoiceId = resolvedInvoiceId || pendingMatch.invoiceId;
      resolvedCedula = resolvedCedula || pendingMatch.cedula;
      if (pendingMatch.reference) {
        resolvedReference = pendingMatch.reference;
      }
      supabasePaymentUpdated = pendingMatch.firestoreSynced;
    }

    const isDonation =
      resolvedCedula.toUpperCase() === 'DONACION' ||
      resolvedInvoiceId.toUpperCase() === 'DONACION' ||
      params.candidates.some((c) => /^DON-ULEP-/i.test(c)) ||
      /\bdonaci[oó]n\b/i.test(params.description || '');

    // When Bold confirms SALE_APPROVED for an invoice (never donations), mark it paid in public.payments
    if (params.status === 'APPROVED' && !isDonation) {
      const paidRes = await markInvoicePaidInSupabase({
        invoiceId: resolvedInvoiceId,
        cedula: resolvedCedula,
        reference: resolvedReference,
        amountCop: params.amountCop,
        updatedBy: params.updatedBy || 'bold-webhook',
      });
      supabasePaymentUpdated = paidRes.updated;
      if (paidRes.matchedInvoiceId) resolvedInvoiceId = paidRes.matchedInvoiceId;
      if (paidRes.matchedCedula) resolvedCedula = paidRes.matchedCedula;
      if (paidRes.matchedReference) resolvedReference = paidRes.matchedReference;
    }

    const cleanEventType = (params.eventType || 'UNKNOWN').trim().toUpperCase();
    const formattedCop =
      params.amountCop > 0 ? `$${Math.round(params.amountCop).toLocaleString('es-CO')}` : '';

    if (pendingMatch) {
      const existingStatusUpper = pendingMatch.status.toUpperCase();
      const isProtectedDowngrade =
        existingStatusUpper === 'APPROVED' &&
        params.status !== 'APPROVED' &&
        params.status !== 'VOIDED';
      const patchPayload: Record<string, unknown> = {
        invoice_id: resolvedInvoiceId || undefined,
        cedula: resolvedCedula || undefined,
        reference: resolvedReference || undefined,
        event_type: cleanEventType,
        bold_payment_id: params.boldPaymentId || undefined,
        bold_subject: params.boldSubject || undefined,
        payment_method: params.paymentMethod || undefined,
        card_brand: params.cardBrand || undefined,
        webhook_event_id: params.webhookEventId || undefined,
        transaction_date: params.transactionDate || new Date().toISOString(),
        amount_cop: params.amountCop > 0 ? String(params.amountCop) : undefined,
        amount_display: formattedCop || undefined,
        firestore_synced:
          cleanEventType === 'VOID_REJECTED' || isProtectedDowngrade
            ? pendingMatch.firestoreSynced
            : supabasePaymentUpdated,
      };
      if (cleanEventType !== 'VOID_REJECTED' && !isProtectedDowngrade) {
        patchPayload.status = params.status;
      }
      await fetch(`${sb.url}/rest/v1/bold_payments?id=eq.${pendingMatch.id}`, {
        method: 'PATCH',
        headers: {
          apikey: sb.serviceKey,
          Authorization: `Bearer ${sb.serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patchPayload),
        signal: AbortSignal.timeout(6000),
      });
    } else {
      const primaryLinkId =
        params.candidates.find(
          (c) => c.startsWith('ULEP-') || c.startsWith('DON-ULEP-') || c.startsWith('LNK_')
        ) || '';
      await fetch(`${sb.url}/rest/v1/bold_payments`, {
        method: 'POST',
        headers: {
          apikey: sb.serviceKey,
          Authorization: `Bearer ${sb.serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates',
        },
        body: JSON.stringify({
          payment_link_id: primaryLinkId.slice(0, 120),
          invoice_id: resolvedInvoiceId,
          cedula: resolvedCedula,
          reference: resolvedReference || primaryLinkId || params.boldPaymentId,
          concept: (params.description || 'Pago recibido vía Webhook Bold').slice(0, 200),
          amount_display: formattedCop,
          amount_cop: String(Math.max(0, Math.round(params.amountCop))),
          currency: params.currency || 'COP',
          status: params.status,
          event_type: cleanEventType,
          bold_payment_id: params.boldPaymentId,
          bold_subject: params.boldSubject,
          payment_method: params.paymentMethod,
          card_brand: params.cardBrand,
          webhook_event_id: params.webhookEventId,
          transaction_date: params.transactionDate || new Date().toISOString(),
          firestore_synced: supabasePaymentUpdated,
        }),
        signal: AbortSignal.timeout(6000),
      });
    }
  } catch (sbErr) {
    markServerSupabaseUnreachable(sbErr);
  }

  return {
    invoiceId: resolvedInvoiceId,
    cedula: resolvedCedula,
    reference: resolvedReference,
    supabasePaymentUpdated,
  };
}

function parseBoldWebhookTimestamp(
  dataObj: Record<string, unknown>,
  event: Record<string, unknown>
): string {
  // 1. Official Bold CloudEvents data.created_at (ISO-8601) or legacy transaction_date
  const explicitDate = String(
    dataObj.created_at || dataObj.transaction_date || event.transaction_date || ''
  ).trim();
  if (explicitDate) {
    return explicitDate.slice(0, 80);
  }

  // 2. Official Bold CloudEvents top-level `time` (Unix epoch in nanoseconds, e.g. 1761060600000000000)
  const rawTime = event.time;
  if (typeof rawTime === 'string' && rawTime.trim()) {
    const trimmed = rawTime.trim();
    if (/^\d{9,22}$/.test(trimmed)) {
      try {
        const big = BigInt(trimmed);
        let ms: number;
        if (trimmed.length >= 17) {
          ms = Number(big / 1_000_000n);
        } else if (trimmed.length >= 14) {
          ms = Number(big / 1_000n);
        } else if (trimmed.length >= 11) {
          ms = Number(big);
        } else {
          ms = Number(big * 1_000n);
        }
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) return d.toISOString();
      } catch {
        // fall through to ISO parse
      }
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) {
      return new Date(parsedMs).toISOString();
    }
  } else if (typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime > 0) {
    let ms = rawTime;
    if (rawTime >= 1e17) {
      ms = Math.floor(rawTime / 1_000_000);
    } else if (rawTime >= 1e14) {
      ms = Math.floor(rawTime / 1_000);
    } else if (rawTime < 1e11) {
      ms = Math.floor(rawTime * 1_000);
    }
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  return new Date().toISOString();
}

const BOLD_WEBHOOK_SETTINGS_PATH = path.join(os.tmpdir(), 'ulep-bold-webhook-settings.json');
let boldSandboxOverrideCache: boolean | null | undefined = undefined;

function readBoldSandboxOverride(): boolean | null {
  if (boldSandboxOverrideCache !== undefined) return boldSandboxOverrideCache;
  try {
    if (fs.existsSync(BOLD_WEBHOOK_SETTINGS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(BOLD_WEBHOOK_SETTINGS_PATH, 'utf8')) as {
        sandboxMode?: unknown;
      };
      if (typeof raw?.sandboxMode === 'boolean') {
        boldSandboxOverrideCache = raw.sandboxMode;
        return boldSandboxOverrideCache;
      }
    }
  } catch {
    // Ignore corrupt temp settings
  }
  boldSandboxOverrideCache = null;
  return null;
}

function isBoldSandboxEnabled(): boolean {
  const override = readBoldSandboxOverride();
  if (override !== null) return override;
  return process.env.BOLD_SANDBOX_MODE?.trim().toLowerCase() === 'true';
}

function setBoldSandboxMode(enabled: boolean): boolean {
  boldSandboxOverrideCache = Boolean(enabled);
  try {
    fs.writeFileSync(
      BOLD_WEBHOOK_SETTINGS_PATH,
      JSON.stringify({ sandboxMode: boldSandboxOverrideCache, updatedAt: new Date().toISOString() }),
      { mode: 0o600 }
    );
  } catch (err) {
    console.warn('[Bold Webhook] Could not persist sandbox settings file:', err);
  }
  return boldSandboxOverrideCache;
}

function getSyncBoldWebhookSecretCandidates(): string[] {
  const { rawApiKey, rawSecretKey, rawWebhookSecret } = readRawBoldEnvVars();
  const candidates = [rawWebhookSecret, rawSecretKey, rawApiKey].filter(
    (val) => Boolean(val) && !/^https?:\/\//i.test(val)
  );
  return Array.from(new Set(candidates));
}

function verifyBoldWebhookSignature(
  rawBody: Buffer,
  receivedSignatureHeader: string,
  secretKey: string
): boolean {
  const receivedHex = receivedSignatureHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(receivedHex)) {
    return false;
  }
  const receivedBuf = Buffer.from(receivedHex, 'hex');

  // 1. Bold official spec (https://developers.bold.co/webhook):
  //    Base64-encode exact raw body UTF-8 bytes, then compute HMAC-SHA256 hex digest.
  const base64Payload = rawBody.toString('base64');
  const computedBase64Hex = crypto
    .createHmac('sha256', secretKey)
    .update(base64Payload, 'utf8')
    .digest('hex');
  const computedBase64Buf = Buffer.from(computedBase64Hex, 'hex');
  if (
    receivedBuf.length === computedBase64Buf.length &&
    crypto.timingSafeEqual(receivedBuf, computedBase64Buf)
  ) {
    return true;
  }

  // 2. Compatibility fallback: HMAC-SHA256 over raw UTF-8 payload bytes
  const computedRawHex = crypto
    .createHmac('sha256', secretKey)
    .update(rawBody)
    .digest('hex');
  const computedRawBuf = Buffer.from(computedRawHex, 'hex');
  if (
    receivedBuf.length === computedRawBuf.length &&
    crypto.timingSafeEqual(receivedBuf, computedRawBuf)
  ) {
    return true;
  }

  return false;
}

function serializeBoldPayment(row: BoldPaymentRow) {
  return {
    id: row.id,
    paymentLinkId: row.paymentLinkId,
    checkoutUrl: row.checkoutUrl,
    invoiceId: row.invoiceId,
    storageMode: row.storageMode,
    cedula: row.cedula,
    reference: row.reference,
    concept: row.concept,
    amountDisplay: row.amountDisplay,
    amountCop: Number.parseInt(row.amountCop, 10) || 0,
    currency: row.currency,
    status: row.status,
    eventType: row.eventType,
    boldPaymentId: row.boldPaymentId,
    boldSubject: row.boldSubject,
    paymentMethod: row.paymentMethod,
    cardBrand: row.cardBrand,
    webhookEventId: row.webhookEventId,
    transactionDate: row.transactionDate,
    firestoreSynced: row.firestoreSynced,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Strict CORS for authorized static frontend origins (e.g. https://fundacionulep.fun on GitHub Pages)
  app.use('/api', (req: Request, res: Response, next) => {
    const trustedOrigin = resolveTrustedRequestOrigin(req);
    if (trustedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', trustedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Audit-Timezone, X-Audit-Locale, X-Audit-Screen, X-Audit-Geo'
      );
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Healthcheck endpoint for uptime monitors
  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true });
  });

  // Bold only sends POST requests to the webhook URL
  app.get('/api/bold/webhook', (_req: Request, res: Response) => {
    res.setHeader('Allow', 'POST');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({ error: 'Method Not Allowed. Bold Webhook solo acepta peticiones POST.' });
  });

  // Bold Webhook MUST run BEFORE express.json() so raw request bytes stay intact for HMAC-SHA256 verification.
  // Per https://developers.bold.co/webhook, this endpoint MUST respond HTTP 200 within 2 seconds.
  app.post(
    '/api/bold/webhook',
    express.raw({ type: '*/*', limit: '256kb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const signatureHeader =
        typeof req.headers['x-bold-signature'] === 'string'
          ? req.headers['x-bold-signature']
          : '';

      // Read secret keys synchronously from process.env (zero external network probes before verifying)
      const secretCandidates = getSyncBoldWebhookSecretCandidates();
      const sandboxMode = isBoldSandboxEnabled();

      if (secretCandidates.length === 0 && !sandboxMode) {
        res.status(503).json({
          error: 'BOLD_WEBHOOK_SECRET / BOLD_SECRET_KEY no está configurada en el servidor.',
        });
        return;
      }

      if (!signatureHeader) {
        res.status(401).json({ error: 'Falta la cabecera de firma x-bold-signature.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : '', 'utf8');

      // Official Bold spec: production uses the account secret key; sandbox signs with an empty string "".
      const verified =
        secretCandidates.some((secret) =>
          verifyBoldWebhookSignature(rawBody, signatureHeader, secret)
        ) || (sandboxMode ? verifyBoldWebhookSignature(rawBody, signatureHeader, '') : false);

      if (!verified) {
        console.warn(
          `[Bold Webhook] Firma rechazada (headerLen=${signatureHeader.length}, candidates=${secretCandidates.length}, sandbox=${sandboxMode})`
        );
        res.status(401).json({ error: 'Firma de webhook Bold inválida.' });
        return;
      }

      let event: Record<string, unknown>;
      try {
        const parsed = JSON.parse(rawBody.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          res.status(400).json({ error: 'Cuerpo JSON de webhook inválido.' });
          return;
        }
        event = parsed as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'No se pudo interpretar el JSON del webhook.' });
        return;
      }

      // Parse official Bold CloudEvents 1.0 schema
      const eventType = typeof event.type === 'string' ? event.type.trim().toUpperCase() : '';
      const webhookEventId = typeof event.id === 'string' ? event.id.trim().slice(0, 120) : '';
      const boldSubject = typeof event.subject === 'string' ? event.subject.trim().slice(0, 80) : '';
      const dataObj =
        event.data && typeof event.data === 'object' && !Array.isArray(event.data)
          ? (event.data as Record<string, unknown>)
          : {};
      const topMetadataObj =
        event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata)
          ? (event.metadata as Record<string, unknown>)
          : {};
      const nestedMetadataObj =
        dataObj.metadata &&
        typeof dataObj.metadata === 'object' &&
        !Array.isArray(dataObj.metadata)
          ? (dataObj.metadata as Record<string, unknown>)
          : {};
      const metadataObj = { ...topMetadataObj, ...nestedMetadataObj };
      const topAmountObj =
        event.amount && typeof event.amount === 'object' && !Array.isArray(event.amount)
          ? (event.amount as Record<string, unknown>)
          : {};
      const nestedAmountObj =
        dataObj.amount && typeof dataObj.amount === 'object' && !Array.isArray(dataObj.amount)
          ? (dataObj.amount as Record<string, unknown>)
          : {};
      const amountObj = { ...topAmountObj, ...nestedAmountObj };
      const topCardObj =
        event.card && typeof event.card === 'object' && !Array.isArray(event.card)
          ? (event.card as Record<string, unknown>)
          : {};
      const nestedCardObj =
        dataObj.card && typeof dataObj.card === 'object' && !Array.isArray(dataObj.card)
          ? (dataObj.card as Record<string, unknown>)
          : {};
      const cardObj = { ...topCardObj, ...nestedCardObj };

      // Official Bold event types: SALE_APPROVED, SALE_REJECTED, VOID_APPROVED, VOID_REJECTED, SALE_EXPIRED
      let mappedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING' = 'PENDING';
      if (eventType === 'SALE_APPROVED' || eventType === 'APPROVED' || eventType === 'PAID') {
        mappedStatus = 'APPROVED';
      } else if (
        eventType === 'SALE_REJECTED' ||
        eventType === 'REJECTED' ||
        eventType === 'FAILED'
      ) {
        mappedStatus = 'REJECTED';
      } else if (
        eventType === 'VOID_APPROVED' ||
        eventType === 'VOIDED' ||
        eventType === 'CANCELLED'
      ) {
        mappedStatus = 'VOIDED';
      } else if (eventType === 'SALE_EXPIRED' || eventType === 'EXPIRED') {
        mappedStatus = 'EXPIRED';
      }

      const descriptionText = String(dataObj.description || event.description || '').trim();
      const descRefMatch = /Factura\s+([A-Za-z0-9._-]{2,60})/i.exec(descriptionText);
      const descCedulaMatch = /(?:C\.?C\.?|CC)\s*([0-9]{5,15})/i.exec(descriptionText);
      const descRef = descRefMatch?.[1]?.trim() || '';
      const descCedula = descCedulaMatch?.[1]?.trim() || '';

      const boldPaymentId = String(dataObj.payment_id || event.payment_id || '')
        .trim()
        .slice(0, 120);
      const candidateRefs = Array.from(
        new Set(
          [
            String(metadataObj.reference || '').trim(),
            String(metadataObj.reference_id || '').trim(),
            String(dataObj.reference_id || event.reference_id || '').trim(),
            String(dataObj.order_id || event.order_id || '').trim(),
            String(dataObj.payment_link || event.payment_link || '').trim(),
            String(dataObj.reference || event.reference || '').trim(),
            descRef,
            boldSubject,
            boldPaymentId,
          ].filter(Boolean)
        )
      );
      const metadataReference = candidateRefs[0] || boldSubject || boldPaymentId;
      const paymentMethod = String(dataObj.payment_method || event.payment_method || '')
        .trim()
        .slice(0, 60);
      const cardBrand = String(cardObj.franchise || cardObj.brand || '')
        .trim()
        .slice(0, 60);
      const rawTotal = Number(
        amountObj.total ?? amountObj.total_amount ?? dataObj.total ?? event.total ?? 0
      );
      const amountCop = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;
      const currency = String(amountObj.currency || 'COP').trim().toUpperCase().slice(0, 10) || 'COP';
      const transactionDate = parseBoldWebhookTimestamp(dataObj, event);
      const parsedOrder = candidateRefs.map(parseUlepOrderId).find(Boolean) || null;
      const auditContext = extractAuditContext(req);

      // Step 1 (synchronous, <2ms): immediately persist into fast local ledger for durability & idempotency
      const fallbackSession = findFallbackBoldByCandidates(candidateRefs);
      const initialCedula = fallbackSession?.cedula || parsedOrder?.cedula || descCedula || '';
      const initialRef =
        fallbackSession?.reference ||
        descRef ||
        parsedOrder?.refSlug ||
        metadataReference ||
        boldSubject;
      const initialInvoiceId = fallbackSession?.invoiceId || '';

      const localUpsert = upsertFallbackBoldConfirmation({
        candidates: candidateRefs,
        invoiceId: initialInvoiceId,
        cedula: initialCedula,
        reference: initialRef,
        description: descriptionText,
        status: mappedStatus,
        eventType: eventType || 'UNKNOWN',
        boldPaymentId,
        boldSubject,
        paymentMethod,
        cardBrand,
        webhookEventId,
        amountCop,
        currency,
        transactionDate,
        firestoreSynced: Boolean(fallbackSession?.firestoreSynced),
      });

      // Step 2: run PostgreSQL + Supabase + Audit persistence asynchronously, bounded by a 1200ms
      // response budget so Bold ALWAYS receives HTTP 200 within its 2-second requirement.
      type PersistOutcome = {
        status: string;
        invoicePaid: boolean;
        invoiceId: string;
        reference: string;
        duplicate: boolean;
      };

      const persistTask: Promise<PersistOutcome> = (async () => {
        let resolvedStatus: string = localUpsert.item.status;
        let resolvedCedula = initialCedula;
        let resolvedRef = initialRef;
        let resolvedInvoiceId = initialInvoiceId;
        let invoiceMarkedPaid = Boolean(localUpsert.item.firestoreSynced);
        let duplicate = localUpsert.duplicate;
        let sqlSaved = false;

        let sqlRowId: number | null = null;
        if (isSqlConfigured) {
          try {
            const sqlRes = await recordBoldWebhookEvent({
              webhookEventId,
              eventType: eventType || 'UNKNOWN',
              status: mappedStatus,
              boldPaymentId,
              boldSubject,
              metadataReference,
              candidateRefs,
              cedula: initialCedula,
              invoiceId: initialInvoiceId,
              description: descriptionText,
              paymentMethod,
              cardBrand,
              amountCop,
              currency,
              transactionDate,
            });
            sqlSaved = true;
            sqlRowId = sqlRes.row.id;
            duplicate = sqlRes.duplicate;
            resolvedStatus = sqlRes.row.status;
            resolvedCedula = sqlRes.row.cedula || resolvedCedula;
            resolvedRef = sqlRes.row.reference || resolvedRef;
            resolvedInvoiceId = sqlRes.row.invoiceId || resolvedInvoiceId;
            invoiceMarkedPaid = Boolean(sqlRes.row.firestoreSynced);
          } catch (sqlErr) {
            console.error(
              '[Bold Webhook] PostgreSQL unavailable, using fallback/Supabase persistence:',
              sqlErr instanceof Error ? sqlErr.message : String(sqlErr)
            );
          }
        }

        if (!duplicate || (resolvedStatus === 'APPROVED' && !invoiceMarkedPaid)) {
          const sbResult = await mirrorConfirmedBoldToSupabase({
            candidates: candidateRefs,
            invoiceId: resolvedInvoiceId,
            cedula: resolvedCedula,
            reference: resolvedRef,
            description: descriptionText,
            status: mappedStatus,
            eventType: eventType || 'UNKNOWN',
            boldPaymentId,
            boldSubject,
            paymentMethod,
            cardBrand,
            webhookEventId,
            amountCop,
            currency,
            transactionDate,
            updatedBy: 'bold-webhook',
          });
          if (sbResult.invoiceId) resolvedInvoiceId = sbResult.invoiceId;
          if (sbResult.cedula) resolvedCedula = sbResult.cedula;
          if (sbResult.reference) resolvedRef = sbResult.reference;
          if (sbResult.supabasePaymentUpdated) invoiceMarkedPaid = true;

          // Also auto-mark SQL payment_queries row as paid when Bold confirms SALE_APPROVED
          if (resolvedStatus === 'APPROVED' && isSqlConfigured && resolvedCedula) {
            const sqlPaidRow = await markPaymentPaidByCedula(resolvedCedula, 'bold-webhook');
            if (sqlPaidRow?.isPaid) {
              invoiceMarkedPaid = true;
            }
          }

          if (invoiceMarkedPaid && sqlRowId !== null && isSqlConfigured) {
            await markBoldPaymentFirestoreSynced(sqlRowId).catch(() => {});
          }

          // Keep local ledger enriched with any resolved Supabase metadata
          upsertFallbackBoldConfirmation({
            candidates: candidateRefs,
            invoiceId: resolvedInvoiceId,
            cedula: resolvedCedula,
            reference: resolvedRef,
            description: descriptionText,
            status: mappedStatus,
            eventType: eventType || 'UNKNOWN',
            boldPaymentId,
            boldSubject,
            paymentMethod,
            cardBrand,
            webhookEventId: '',
            amountCop,
            currency,
            transactionDate,
            firestoreSynced: invoiceMarkedPaid,
          });
        }

        if (mappedStatus === 'APPROVED' && !duplicate && sqlSaved) {
          try {
            await recordAuditLog({
              action: 'CAMBIAR_ESTADO',
              module: 'PAGOS',
              targetKey: resolvedCedula || resolvedRef || boldPaymentId || 'Bold',
              actor: 'webhook-bold',
              summary: `Pago confirmado vía Webhook Bold (${resolvedRef || boldPaymentId})`,
              details: `Estado: ${eventType} · Método: ${paymentMethod || 'Bold'}${
                amountCop > 0 ? ` · Valor: $${amountCop.toLocaleString('es-CO')} ${currency}` : ''
              } · ID Bold: ${boldPaymentId || boldSubject || 'N/A'}`,
              ...auditContext,
            });
          } catch (auditErr) {
            console.error('[Bold Webhook] Audit log failed:', auditErr);
          }
        }

        if (!duplicate) {
          const isDonation =
            resolvedCedula === 'DONACION' ||
            resolvedInvoiceId === 'DONACION' ||
            /^DON/i.test(resolvedRef);
          const statusLabel =
            resolvedStatus === 'APPROVED'
              ? 'Aprobado'
              : resolvedStatus === 'REJECTED'
              ? 'Rechazado'
              : resolvedStatus === 'VOIDED'
              ? 'Anulado'
              : resolvedStatus;
          const amountText =
            amountCop > 0
              ? `$${Math.round(amountCop).toLocaleString('es-CO')} ${currency}`
              : 'No informado';

          notifyActivityInBackground({
            eventType: isDonation ? 'donacion' : 'pago',
            title: isDonation
              ? `Donación ${statusLabel.toLowerCase()} vía Bold (${amountText})`
              : `Pago ${statusLabel.toLowerCase()} vía Bold (${resolvedRef || boldPaymentId || 'Sin referencia'})`,
            summary: isDonation
              ? `Bold confirmó una notificación de donación (${eventType || resolvedStatus}) por ${amountText}.`
              : `Bold confirmó una actualización de pago (${eventType || resolvedStatus}) para la referencia ${
                  resolvedRef || boldPaymentId || 'sin referencia'
                }.`,
            details: [
              { label: 'Estado', value: `${statusLabel} (${eventType || 'WEBHOOK'})` },
              { label: 'Valor', value: amountText },
              ...(resolvedCedula && resolvedCedula !== 'DONACION'
                ? [{ label: 'Cédula / Documento', value: resolvedCedula }]
                : []),
              ...(resolvedRef ? [{ label: 'Referencia / Orden', value: resolvedRef }] : []),
              ...(descriptionText ? [{ label: 'Concepto', value: descriptionText }] : []),
              ...(paymentMethod
                ? [
                    {
                      label: 'Método de pago',
                      value: cardBrand ? `${paymentMethod} (${cardBrand})` : paymentMethod,
                    },
                  ]
                : []),
              ...(boldPaymentId ? [{ label: 'ID Transacción Bold', value: boldPaymentId }] : []),
              {
                label: 'Factura actualizada automáticamente',
                value: invoiceMarkedPaid ? 'Sí, marcada como pagada' : 'Pendiente / No aplica',
              },
            ],
            pagePath: isDonation ? '/donaciones.html' : '/tramites.html',
            dedupeKey: webhookEventId
              ? `bold-webhook:${webhookEventId}`
              : `bold-webhook:${boldPaymentId || resolvedRef}:${resolvedStatus}`,
          });
        }

        console.log(
          `[Bold Webhook] Evento procesado (${eventType || 'UNKNOWN'}): id=${
            webhookEventId || 'N/A'
          } ref=${resolvedRef || 'N/A'} cedula=${resolvedCedula || 'N/A'} estado=${resolvedStatus} sql=${sqlSaved}`
        );

        return {
          status: resolvedStatus,
          invoicePaid: invoiceMarkedPaid,
          invoiceId: resolvedInvoiceId,
          reference: resolvedRef,
          duplicate,
        };
      })();

      // Never allow unhandled rejections if background completion runs after HTTP 200
      persistTask.catch((bgErr) => {
        console.error('[Bold Webhook] Background persistence error:', bgErr);
      });

      const FAST_ACK_BUDGET_MS = 1200;
      const raceResult = await Promise.race<
        { done: true; outcome: PersistOutcome } | { done: false }
      >([
        persistTask.then((outcome) => ({ done: true as const, outcome })),
        new Promise<{ done: false }>((resolve) =>
          setTimeout(() => resolve({ done: false }), FAST_ACK_BUDGET_MS)
        ),
      ]);

      if (raceResult.done) {
        res.status(200).json({
          received: true,
          eventId: webhookEventId,
          eventType: eventType || 'UNKNOWN',
          status: raceResult.outcome.status,
          invoicePaid: raceResult.outcome.invoicePaid,
          invoiceId: raceResult.outcome.invoiceId,
          reference: raceResult.outcome.reference,
          duplicate: raceResult.outcome.duplicate,
        });
        return;
      }

      // Respond 200 OK before Bold's 2-second deadline while persistence finishes cleanly in background
      res.status(200).json({
        received: true,
        queued: true,
        eventId: webhookEventId,
        eventType: eventType || 'UNKNOWN',
        status: localUpsert.item.status,
        reference: initialRef,
        duplicate: localUpsert.duplicate,
      });
    }
  );

  app.use(express.json({ limit: '512kb' }));

  const requireAdmin = createAdminGuard(isValidSessionToken);

  // PUBLIC: Prepare signed configuration for Bold's official Botón de Pagos (boldPaymentButton.js)
  // Computes SHA-256 integritySignature strictly on the server so BOLD_SECRET_KEY never leaves the backend
  app.post('/api/bold/checkout-config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    if (!checkBoldLinkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Has realizado demasiadas solicitudes de pago. Intenta nuevamente en unos minutos.',
      });
      return;
    }

    const creds = await resolveBoldCredentials(false, false);
    const boldApiKey = creds.apiKey;
    const boldSecretKey = creds.secretKey;
    if (!boldApiKey || !boldSecretKey) {
      res.status(503).json({
        code: 'BOLD_NOT_CONFIGURED',
        error:
          'El botón de pagos Bold aún no está activado en este servidor. Configura BOLD_API_KEY y BOLD_SECRET_KEY en las variables de entorno del servidor donde está desplegada la aplicación.',
      });
      return;
    }
    if (creds.diagnostics.apiEqualsSecret && !creds.verifiedWithBold) {
      res.status(503).json({
        error:
          'Error de configuración de Bold: BOLD_API_KEY tiene la misma Llave secreta que BOLD_SECRET_KEY. Reemplaza BOLD_API_KEY por la Llave de identidad de Bold.',
      });
      return;
    }
    if (creds.apiScope === 'online_api_only' && !creds.buttonReady) {
      res.status(403).json({
        code: 'BOLD_WRONG_KEY_SCOPE',
        error:
          'La llave de Bold configurada pertenece a "API de Pagos en Línea" y no al "Botón de pagos". Actualiza BOLD_API_KEY y BOLD_SECRET_KEY con las llaves de Botón de pagos desde tu panel de Bold.',
      });
      return;
    }

    const rawCedula = typeof req.body?.cedula === 'string' ? req.body.cedula.replace(/\D/g, '') : '';
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 60) : '';
    const invoiceId =
      typeof req.body?.invoiceId === 'string' ? req.body.invoiceId.trim() : '';
    const storageMode = req.body?.storageMode === 'legacy' ? 'legacy' : 'multi';
    const rawAmount = typeof req.body?.amount === 'string' ? req.body.amount.trim().slice(0, 40) : '';
    const rawConcept =
      typeof req.body?.concept === 'string' ? req.body.concept.trim().slice(0, 160) : '';

    if (!CEDULA_REGEX.test(rawCedula)) {
      res.status(400).json({ error: 'Número de cédula inválido.' });
      return;
    }
    if (!reference) {
      res.status(400).json({ error: 'La factura requiere una referencia válida.' });
      return;
    }
    if (!INVOICE_ID_REGEX.test(invoiceId)) {
      res.status(400).json({ error: 'Identificador de factura inválido.' });
      return;
    }

    const explicitAmountCop =
      typeof req.body?.amountCop === 'number' && Number.isFinite(req.body.amountCop)
        ? Math.round(req.body.amountCop)
        : 0;
    const parsedAmountCop = parseCopAmount(rawAmount);
    const amountCop = explicitAmountCop >= 1000 ? explicitAmountCop : parsedAmountCop;

    if (amountCop < 1000) {
      res.status(400).json({
        error:
          'Esta factura no tiene un valor válido (mínimo $1.000 COP) para enviarla a la pasarela Bold.',
      });
      return;
    }

    if (!boldSecretKey) {
      res.status(503).json({
        error:
          'Falta configurar BOLD_SECRET_KEY en el servidor para enviar el valor firmado a Bold.',
      });
      return;
    }

    const refSlug = reference.replace(/[^A-Za-z0-9_]/g, '').slice(0, 18) || 'FACT';
    const uniqueSuffix = `${Date.now().toString(36).slice(-5).toUpperCase()}${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;
    const orderId = `ULEP-${rawCedula}-${refSlug}-${uniqueSuffix}`.slice(0, 60);

    const currency = 'COP';
    const amountStr = String(amountCop);
    // Bold Botón de Pagos official integrity signature: SHA-256(orderId + amount + currency + secretKey)
    const integritySignature = crypto
      .createHash('sha256')
      .update(`${orderId}${amountStr}${currency}${boldSecretKey}`, 'utf8')
      .digest('hex');

    const description = (
      rawConcept ? `Factura ${reference} - ${rawConcept}` : `Factura ${reference} - Fundación ULEP`
    ).slice(0, 100);

    // Pure HTTPS URL without query params or hash fragments (Bold appends ?bold-order-id=...&bold-tx-status=...)
    const publicOrigin = resolvePublicOrigin(req);
    const redirectionUrl = publicOrigin.startsWith('https://')
      ? `${publicOrigin}/`
      : '';
    const originUrl = redirectionUrl;

    const sessionPayload = {
      paymentLinkId: orderId,
      checkoutUrl: 'https://checkout.bold.co/library/boldPaymentButton.js',
      invoiceId,
      storageMode,
      cedula: rawCedula,
      reference,
      concept: rawConcept || 'Pago institucional Fundación ULEP',
      amountDisplay: rawAmount || (amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : ''),
      amountCop,
      currency,
    };

    recordFallbackBoldSession(sessionPayload);
    if (isSqlConfigured) {
      try {
        await createBoldPaymentSession(sessionPayload);
      } catch (error) {
        console.warn('Bold checkout-config SQL log skipped:', error);
      }
    }
    await recordBoldSessionInSupabase(sessionPayload);

    notifyActivityInBackground({
      eventType: 'pago',
      title: `Inicio de pago en línea (${reference})`,
      summary: `Un usuario abrió el Botón de Pagos Bold para cancelar la factura ${reference}.`,
      details: [
        ...(rawCedula ? [{ label: 'Cédula / Documento', value: rawCedula }] : []),
        { label: 'Referencia', value: reference },
        { label: 'Concepto', value: sessionPayload.concept },
        { label: 'Valor', value: sessionPayload.amountDisplay || `$${amountCop.toLocaleString('es-CO')} COP` },
        { label: 'Orden Bold', value: orderId },
      ],
      pagePath: '/tramites.html',
      dedupeKey: `bold-checkout:${orderId}`,
    });

    res.status(201).json({
      apiKey: boldApiKey,
      orderId,
      amount: amountStr,
      currency,
      integritySignature,
      description,
      redirectionUrl,
      originUrl,
      amountCop,
      emailNotified: isResendConfigured(),
    });
  });

  // PUBLIC: Create a Bold hosted payment link for a specific invoice (API key stays strictly on server)
  app.post('/api/bold/create-link', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    if (!checkBoldLinkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Has realizado demasiadas solicitudes de pago. Intenta nuevamente en unos minutos.',
      });
      return;
    }

    const creds = await resolveBoldCredentials();
    const boldApiKey = creds.apiKey;
    if (!boldApiKey) {
      res.status(503).json({
        error:
          'La pasarela Bold aún no está activada. El administrador debe configurar la variable BOLD_API_KEY en el servidor.',
      });
      return;
    }

    const rawCedula = typeof req.body?.cedula === 'string' ? req.body.cedula.replace(/\D/g, '') : '';
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 60) : '';
    const invoiceId =
      typeof req.body?.invoiceId === 'string' ? req.body.invoiceId.trim() : '';
    const storageMode = req.body?.storageMode === 'legacy' ? 'legacy' : 'multi';
    const rawAmount = typeof req.body?.amount === 'string' ? req.body.amount.trim().slice(0, 40) : '';
    const rawConcept =
      typeof req.body?.concept === 'string' ? req.body.concept.trim().slice(0, 160) : '';

    if (!CEDULA_REGEX.test(rawCedula)) {
      res.status(400).json({ error: 'Número de cédula inválido.' });
      return;
    }
    if (!reference) {
      res.status(400).json({ error: 'La factura requiere una referencia válida.' });
      return;
    }
    if (!INVOICE_ID_REGEX.test(invoiceId)) {
      res.status(400).json({ error: 'Identificador de factura inválido.' });
      return;
    }

    const amountCop = parseCopAmount(rawAmount);
    if (amountCop > 0 && amountCop < 1000) {
      res.status(400).json({
        error: 'Bold requiere un monto mínimo de $1.000 COP para pagos con valor fijo.',
      });
      return;
    }

    const description = (
      rawConcept ? `Factura ${reference} - ${rawConcept}` : `Factura ${reference} - Fundación ULEP`
    ).slice(0, 100);

    const publicOrigin = resolvePublicOrigin(req);
    const callbackUrl = publicOrigin.startsWith('https://')
      ? `${publicOrigin}/`
      : '';

    // Official Bold POST /online/link/v1 schema (no top-level `reference` property)
    const boldRequestBody: Record<string, unknown> = {
      amount_type: amountCop >= 1000 ? 'CLOSE' : 'OPEN',
      description,
    };

    if (amountCop >= 1000) {
      boldRequestBody.amount = {
        currency: 'COP',
        total_amount: amountCop,
        tip_amount: 0,
      };
    }

    if (callbackUrl) {
      boldRequestBody.callback_url = callbackUrl;
    }

    try {
      const boldResponse = await fetch(BOLD_LINK_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `x-api-key ${boldApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(boldRequestBody),
      });

      const boldData = (await boldResponse.json().catch(() => null)) as {
        payload?: { payment_link?: string; url?: string };
        errors?: { message?: string }[] | string[];
        message?: string;
      } | null;

      if (!boldResponse.ok || !boldData?.payload?.url || !boldData?.payload?.payment_link) {
        const firstErr = Array.isArray(boldData?.errors)
          ? typeof boldData.errors[0] === 'string'
            ? boldData.errors[0]
            : boldData.errors[0]?.message
          : boldData?.message;

        if (boldResponse.status === 403) {
          console.warn(
            '[Bold create-link] La llave Bold actual no tiene habilitada la API de Links de Pago (HTTP 403); usa Botón de Pagos.'
          );
          res.status(403).json({
            code: 'BOLD_LINK_API_FORBIDDEN',
            error:
              'Tu cuenta Bold usa Botón de Pagos y no tiene habilitada la API de Links de Pago. Desactiva bloqueadores de scripts en el navegador para abrir el Botón de Pagos Bold.',
          });
          return;
        }

        console.warn('[Bold create-link] Respuesta no exitosa HTTP', boldResponse.status);
        res.status(502).json({
          error:
            firstErr ||
            `Bold rechazó la solicitud (HTTP ${boldResponse.status}). Verifica tus llaves BOLD_API_KEY y BOLD_SECRET_KEY.`,
        });
        return;
      }

      const checkoutUrl = String(boldData.payload.url).trim();
      const paymentLinkId = String(boldData.payload.payment_link).trim();

      if (!isAllowedBoldCheckoutUrl(checkoutUrl)) {
        res.status(502).json({ error: 'La URL devuelta por Bold no es válida.' });
        return;
      }

      const linkSessionPayload = {
        paymentLinkId,
        checkoutUrl,
        invoiceId,
        storageMode,
        cedula: rawCedula,
        reference,
        concept: rawConcept || 'Pago institucional Fundación ULEP',
        amountDisplay: rawAmount || (amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : ''),
        amountCop,
        currency: 'COP',
      };

      recordFallbackBoldSession(linkSessionPayload);
      if (isSqlConfigured) {
        try {
          await createBoldPaymentSession(linkSessionPayload);
        } catch (error) {
          console.warn('Bold create-link SQL log skipped:', error);
        }
      }
      await recordBoldSessionInSupabase(linkSessionPayload);

      notifyActivityInBackground({
        eventType: 'pago',
        title: `Enlace de pago generado (${reference})`,
        summary: `Se generó un enlace de pago en Bold para la referencia ${reference}.`,
        details: [
          ...(rawCedula ? [{ label: 'Cédula / Documento', value: rawCedula }] : []),
          { label: 'Referencia', value: reference },
          { label: 'Concepto', value: linkSessionPayload.concept },
          { label: 'Valor', value: linkSessionPayload.amountDisplay || `$${amountCop.toLocaleString('es-CO')} COP` },
          { label: 'ID Link Bold', value: paymentLinkId },
        ],
        pagePath: '/tramites.html',
        dedupeKey: `bold-link:${paymentLinkId}`,
      });

      res.status(201).json({
        paymentLinkId,
        url: checkoutUrl,
        amountCop,
      });
    } catch (error) {
      console.error('Bold create-link request failed:', error);
      res.status(502).json({
        error: 'No se pudo conectar con la pasarela Bold. Intenta nuevamente en unos segundos.',
      });
    }
  });

  // PUBLIC: Lightweight non-secret Bold connectivity status check
  app.get('/api/bold/verify', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const creds = await resolveBoldCredentials(true);
    res.json({
      connected: creds.verifiedWithBold || creds.buttonReady,
      restApiVerified: creds.verifiedWithBold,
      buttonReady: creds.buttonReady,
      apiScope: creds.apiScope,
      keysSwapped: creds.keysSwapped,
      apiEqualsSecret: creds.diagnostics.apiEqualsSecret,
      webhookLooksLikeUrl: creds.diagnostics.webhookLooksLikeUrl,
      hasApiKey: Boolean(creds.apiKey),
      hasSecretKey: Boolean(creds.secretKey),
      hasWebhookSecret: Boolean(creds.webhookSecret || creds.secretKey),
      paymentMethodsCount: creds.paymentMethodsCount,
      error: creds.lastError || undefined,
    });
  });

  // PUBLIC: Prepare signed configuration for Bold's official Botón de Pagos for custom-amount donations
  app.post('/api/bold/donation-config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    if (!checkBoldLinkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Has realizado demasiadas solicitudes. Intenta nuevamente en unos minutos.',
      });
      return;
    }

    const creds = await resolveBoldCredentials(false, false);
    const boldApiKey = creds.apiKey;
    const boldSecretKey = creds.secretKey;
    if (!boldApiKey || !boldSecretKey) {
      res.status(503).json({
        code: 'BOLD_NOT_CONFIGURED',
        error:
          'El botón de donaciones Bold aún no está activado en este servidor. Configura BOLD_API_KEY y BOLD_SECRET_KEY en las variables de entorno del servidor donde está desplegada la aplicación.',
      });
      return;
    }
    if (creds.diagnostics.apiEqualsSecret && !creds.verifiedWithBold) {
      res.status(503).json({
        error:
          'Error de configuración de Bold: BOLD_API_KEY tiene la misma Llave secreta que BOLD_SECRET_KEY. Reemplaza BOLD_API_KEY por la Llave de identidad de Bold.',
      });
      return;
    }
    if (creds.apiScope === 'online_api_only' && !creds.buttonReady) {
      res.status(403).json({
        code: 'BOLD_WRONG_KEY_SCOPE',
        error:
          'La llave de Bold configurada pertenece a "API de Pagos en Línea" y no al "Botón de pagos". Actualiza BOLD_API_KEY y BOLD_SECRET_KEY con las llaves de Botón de pagos desde tu panel de Bold.',
      });
      return;
    }

    const rawAmount =
      typeof req.body?.amount === 'number'
        ? String(Math.round(req.body.amount))
        : typeof req.body?.amount === 'string'
        ? req.body.amount.trim().slice(0, 40)
        : '';
    const donorName =
      typeof req.body?.donorName === 'string'
        ? req.body.donorName.replace(/[\r\n<>]/g, ' ').trim().slice(0, 60)
        : '';

    const amountCop = parseCopAmount(rawAmount);
    if (amountCop > 0 && amountCop < 1000) {
      res.status(400).json({
        error: 'Bold requiere un valor mínimo de $1.000 COP para donaciones en línea.',
      });
      return;
    }
    if (amountCop > 50_000_000) {
      res.status(400).json({
        error: 'El monto máximo por transacción en línea es de $50.000.000 COP.',
      });
      return;
    }

    const uniqueSuffix = `${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;
    const orderId = `DON-ULEP-${uniqueSuffix}`.slice(0, 60);
    const currency = 'COP';
    // Official Bold Botón de Pagos open-amount spec: use explicit "0" + SHA-256(orderId + "0" + currency + secretKey)
    const amountStr = amountCop >= 1000 ? String(amountCop) : '0';
    const integritySignature = crypto
      .createHash('sha256')
      .update(`${orderId}${amountStr}${currency}${boldSecretKey}`, 'utf8')
      .digest('hex');

    const description = (
      donorName
        ? `Donación Fundación ULEP - ${donorName}`
        : 'Donación voluntaria Fundación ULEP'
    ).slice(0, 100);

    // Pure HTTPS URL without query params or hash fragments (Bold appends ?bold-order-id=...&bold-tx-status=...)
    const publicOrigin = resolvePublicOrigin(req);
    const redirectionUrl = publicOrigin.startsWith('https://')
      ? `${publicOrigin}/`
      : '';
    const originUrl = redirectionUrl;

    const donationSessionPayload = {
      paymentLinkId: orderId,
      checkoutUrl: 'https://checkout.bold.co/library/boldPaymentButton.js',
      invoiceId: 'DONACION',
      storageMode: 'multi',
      cedula: 'DONACION',
      reference: orderId,
      concept: description,
      amountDisplay: amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : 'Valor libre',
      amountCop,
      currency,
    };

    recordFallbackBoldSession(donationSessionPayload);
    if (isSqlConfigured) {
      try {
        await createBoldPaymentSession(donationSessionPayload);
      } catch (error) {
        console.error('Bold donation-config persistence warning:', error);
      }
    }
    await recordBoldSessionInSupabase(donationSessionPayload);

    notifyActivityInBackground({
      eventType: 'donacion',
      title: `Inicio de donación (${donationSessionPayload.amountDisplay})`,
      summary: `Un visitante inició una donación voluntaria en línea a través de Bold.`,
      details: [
        ...(donorName ? [{ label: 'Donante', value: donorName }] : []),
        { label: 'Valor', value: donationSessionPayload.amountDisplay },
        { label: 'Descripción', value: description },
        { label: 'Orden Bold', value: orderId },
      ],
      pagePath: '/donaciones.html',
      dedupeKey: `bold-donation:${orderId}`,
    });

    res.status(201).json({
      apiKey: boldApiKey,
      orderId,
      amount: amountStr,
      currency,
      integritySignature,
      description,
      redirectionUrl,
      originUrl,
      amountCop,
      emailNotified: isResendConfigured(),
    });
  });

  // PUBLIC: Fallback Bold hosted Payment Link for custom-amount donations
  app.post('/api/bold/donation-link', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    if (!checkBoldLinkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Has realizado demasiadas solicitudes. Intenta nuevamente en unos minutos.',
      });
      return;
    }

    const creds = await resolveBoldCredentials();
    const boldApiKey = creds.apiKey;
    if (!boldApiKey) {
      res.status(503).json({
        error:
          'La pasarela Bold aún no está activada. El administrador debe configurar BOLD_API_KEY en el servidor.',
      });
      return;
    }

    const rawAmount =
      typeof req.body?.amount === 'number'
        ? String(Math.round(req.body.amount))
        : typeof req.body?.amount === 'string'
        ? req.body.amount.trim().slice(0, 40)
        : '';
    const donorName =
      typeof req.body?.donorName === 'string'
        ? req.body.donorName.replace(/[\r\n<>]/g, ' ').trim().slice(0, 60)
        : '';

    const amountCop = parseCopAmount(rawAmount);
    if (amountCop > 0 && amountCop < 1000) {
      res.status(400).json({
        error: 'Bold requiere un valor mínimo de $1.000 COP para donaciones en línea.',
      });
      return;
    }
    if (amountCop > 50_000_000) {
      res.status(400).json({
        error: 'El monto máximo por transacción en línea es de $50.000.000 COP.',
      });
      return;
    }

    const uniqueSuffix = `${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;
    const reference = `DON-ULEP-${uniqueSuffix}`.slice(0, 60);
    const description = (
      donorName
        ? `Donación Fundación ULEP - ${donorName}`
        : 'Donación voluntaria Fundación ULEP'
    ).slice(0, 100);

    const publicOrigin = resolvePublicOrigin(req);
    const callbackUrl = publicOrigin.startsWith('https://')
      ? `${publicOrigin}/`
      : '';

    // Official Bold POST /online/link/v1 schema (no top-level `reference` property)
    const boldRequestBody: Record<string, unknown> = {
      amount_type: amountCop >= 1000 ? 'CLOSE' : 'OPEN',
      description,
    };

    if (amountCop >= 1000) {
      boldRequestBody.amount = {
        currency: 'COP',
        total_amount: amountCop,
        tip_amount: 0,
      };
    }

    if (callbackUrl) {
      boldRequestBody.callback_url = callbackUrl;
    }

    try {
      const boldResponse = await fetch(BOLD_LINK_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `x-api-key ${boldApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(boldRequestBody),
      });

      const boldData = (await boldResponse.json().catch(() => null)) as {
        payload?: { payment_link?: string; url?: string };
        errors?: { message?: string }[] | string[];
        message?: string;
      } | null;

      if (!boldResponse.ok || !boldData?.payload?.url || !boldData?.payload?.payment_link) {
        const firstErr = Array.isArray(boldData?.errors)
          ? typeof boldData.errors[0] === 'string'
            ? boldData.errors[0]
            : boldData.errors[0]?.message
          : boldData?.message;

        if (boldResponse.status === 403) {
          console.warn(
            '[Bold donation-link] La llave Bold actual no tiene habilitada la API de Links de Pago (HTTP 403); usa Botón de Pagos.'
          );
          res.status(403).json({
            code: 'BOLD_LINK_API_FORBIDDEN',
            error:
              'Tu cuenta Bold usa Botón de Pagos y no tiene habilitada la API de Links de Pago. Desactiva bloqueadores de scripts en el navegador para abrir el Botón de Pagos Bold.',
          });
          return;
        }

        console.warn('[Bold donation-link] Respuesta no exitosa HTTP', boldResponse.status);
        res.status(502).json({
          error:
            firstErr ||
            `Bold rechazó el link de donación (HTTP ${boldResponse.status}). Verifica tus llaves BOLD_API_KEY y BOLD_SECRET_KEY.`,
        });
        return;
      }

      const checkoutUrl = String(boldData.payload.url).trim();
      const paymentLinkId = String(boldData.payload.payment_link).trim();

      if (!isAllowedBoldCheckoutUrl(checkoutUrl)) {
        res.status(502).json({ error: 'La URL devuelta por Bold no es válida.' });
        return;
      }

      try {
        await createBoldPaymentSession({
          paymentLinkId,
          checkoutUrl,
          invoiceId: 'DONACION',
          storageMode: 'multi',
          cedula: 'DONACION',
          reference,
          concept: description,
          amountDisplay: amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : 'Valor libre',
          amountCop,
          currency: 'COP',
        });
      } catch (persistErr) {
        console.error('Bold donation-link persistence warning:', persistErr);
      }

      notifyActivityInBackground({
        eventType: 'donacion',
        title: `Enlace de donación generado (${
          amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')} COP` : 'Valor libre'
        })`,
        summary: `Se generó un enlace de donación en Bold desde el sitio web.`,
        details: [
          ...(donorName ? [{ label: 'Donante', value: donorName }] : []),
          {
            label: 'Valor',
            value: amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')} COP` : 'Valor libre',
          },
          { label: 'Descripción', value: description },
          { label: 'ID Link Bold', value: paymentLinkId },
        ],
        pagePath: '/donaciones.html',
        dedupeKey: `bold-donation-link:${paymentLinkId}`,
      });

      res.status(201).json({
        paymentLinkId,
        url: checkoutUrl,
        amountCop,
      });
    } catch (error) {
      console.error('Bold donation-link request failed:', error);
      res.status(502).json({
        error: 'No se pudo conectar con la pasarela Bold. Intenta nuevamente en unos segundos.',
      });
    }
  });

  // PUBLIC: Query a Bold transaction or payment link status by ID (server-verified against Bold API + local DB)
  const BOLD_TX_ID_REGEX = /^[A-Za-z0-9_-]{4,120}$/;
  const normalizeBoldRemoteStatus = (
    raw: unknown
  ): 'APPROVED' | 'REJECTED' | 'PENDING' | 'VOIDED' | 'EXPIRED' => {
    const val = String(raw ?? '').trim().toUpperCase();
    if (
      val === 'PAID' ||
      val === 'APPROVED' ||
      val === 'SALE_APPROVED' ||
      val === 'COMPLETED' ||
      val === 'SUCCEEDED' ||
      val === 'SUCCESS'
    ) {
      return 'APPROVED';
    }
    if (
      val === 'REJECTED' ||
      val === 'FAILED' ||
      val === 'SALE_REJECTED' ||
      val === 'DECLINED'
    ) {
      return 'REJECTED';
    }
    if (
      val === 'VOIDED' ||
      val === 'CANCELLED' ||
      val === 'CANCELED' ||
      val === 'VOID_APPROVED'
    ) {
      return 'VOIDED';
    }
    if (val === 'EXPIRED') return 'EXPIRED';
    return 'PENDING';
  };

  const queryBoldRemoteTransaction = async (
    orderId: string,
    boldApiKey: string
  ): Promise<Record<string, unknown> | null> => {
    const candidateUrls = orderId.startsWith('LNK_')
      ? [`${BOLD_LINK_API_URL}/${encodeURIComponent(orderId)}`]
      : [
          `${BOLD_PAYMENT_VOUCHER_URL}/${encodeURIComponent(orderId)}`,
          `${BOLD_ONLINE_API_URL}/v1/payment-intent/${encodeURIComponent(orderId)}`,
        ];

    for (const targetUrl of candidateUrls) {
      try {
        const boldRes = await fetch(targetUrl, {
          method: 'GET',
          headers: {
            Authorization: `x-api-key ${boldApiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(6500),
        });
        if (!boldRes.ok) continue;
        const remote = (await boldRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (remote && typeof remote === 'object') {
          return remote;
        }
      } catch {
        // Try next Bold API endpoint
      }
    }
    return null;
  };

  app.get('/api/bold/transactions/:transactionId', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = extractClientIp(req);
    if (!checkBoldLinkRateLimit(ip)) {
      res.status(429).json({
        error: 'Demasiadas consultas seguidas. Espera un momento e intenta nuevamente.',
      });
      return;
    }

    const rawId = String(req.params.transactionId ?? '').trim();
    if (!BOLD_TX_ID_REGEX.test(rawId)) {
      res.status(400).json({ error: 'Identificador de transacción Bold inválido.' });
      return;
    }

    let localRow: BoldPaymentRow | null = null;
    if (isSqlConfigured) {
      try {
        localRow = await findBoldPaymentByTransactionId(rawId);
      } catch (err) {
        console.error('Local Bold transaction lookup failed:', err);
      }
    }

    const fallbackRow = findFallbackBoldByCandidates([rawId]);
    const sbRow = await findPendingBoldSessionInSupabase([rawId]);
    const parsedFromId = parseUlepOrderId(rawId);

    const knownInvoiceId = localRow?.invoiceId || sbRow?.invoiceId || fallbackRow?.invoiceId || '';
    const knownCedula =
      localRow?.cedula || sbRow?.cedula || fallbackRow?.cedula || parsedFromId?.cedula || '';
    const knownReference =
      localRow?.reference ||
      sbRow?.reference ||
      fallbackRow?.reference ||
      parsedFromId?.refSlug ||
      rawId;

    const creds = await resolveBoldCredentials(false, true);
    const boldApiKey = creds.apiKey;

    if (boldApiKey) {
      try {
        const remote = await queryBoldRemoteTransaction(rawId, boldApiKey);
        if (remote) {
          const payload =
            remote.payload && typeof remote.payload === 'object'
              ? (remote.payload as Record<string, unknown>)
              : remote.data && typeof remote.data === 'object'
                ? (remote.data as Record<string, unknown>)
                : remote;
          const rawStatus =
            payload.payment_status ??
            payload.tx_status ??
            payload.transaction_status ??
            payload.status ??
            remote.payment_status ??
            remote.tx_status ??
            remote.status;
          const normalizedStatus = normalizeBoldRemoteStatus(rawStatus);
          const totalObj =
            payload.amount && typeof payload.amount === 'object'
              ? (payload.amount as Record<string, unknown>)
              : null;
          const amountCop = Number(
            payload.total ??
              totalObj?.total_amount ??
              totalObj?.total ??
              payload.amount ??
              localRow?.amountCop ??
              sbRow?.amountCop ??
              fallbackRow?.amountCop ??
              0
          );
            const safeAmountCop = Number.isFinite(amountCop) ? Math.max(0, Math.round(amountCop)) : 0;
            const currency = String(payload.currency ?? totalObj?.currency ?? 'COP');
            const paymentMethod = String(
              payload.payment_method ??
                localRow?.paymentMethod ??
                sbRow?.paymentMethod ??
                fallbackRow?.paymentMethod ??
                ''
            ).trim();
            const transactionDate = String(
              payload.transaction_date ??
                payload.creation_date ??
                localRow?.transactionDate ??
                sbRow?.transactionDate ??
                fallbackRow?.transactionDate ??
                ''
            ).trim();
            const remotePaymentId = String(
              payload.payment_id ?? payload.transaction_id ?? ''
            ).trim();

            let reconciledInvoiceId = knownInvoiceId;
            let reconciledCedula = knownCedula;
            let reconciledRef = knownReference;

            // Server-to-server verified terminal status directly from Bold API: reconcile immediately
            if (
              normalizedStatus === 'APPROVED' ||
              normalizedStatus === 'REJECTED' ||
              normalizedStatus === 'VOIDED' ||
              normalizedStatus === 'EXPIRED'
            ) {
              const apiEventType =
                normalizedStatus === 'APPROVED'
                  ? 'API_VERIFIED_APPROVED'
                  : normalizedStatus === 'VOIDED'
                    ? 'API_VERIFIED_VOIDED'
                    : normalizedStatus === 'EXPIRED'
                      ? 'API_VERIFIED_EXPIRED'
                      : 'API_VERIFIED_REJECTED';

              const persistedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' =
                normalizedStatus === 'APPROVED'
                  ? 'APPROVED'
                  : normalizedStatus === 'VOIDED'
                    ? 'VOIDED'
                    : normalizedStatus === 'EXPIRED'
                      ? 'EXPIRED'
                      : 'REJECTED';

              const sbSync = await mirrorConfirmedBoldToSupabase({
                candidates: [rawId, remotePaymentId].filter(Boolean),
                invoiceId: knownInvoiceId,
                cedula: knownCedula,
                reference: knownReference,
                status: persistedStatus,
                eventType: apiEventType,
                boldPaymentId: remotePaymentId,
                boldSubject: rawId,
                paymentMethod,
                cardBrand: '',
                webhookEventId: '',
                amountCop: safeAmountCop,
                currency,
                transactionDate,
                updatedBy: 'bold-api-verify',
              });
              reconciledInvoiceId = sbSync.invoiceId || knownInvoiceId;
              reconciledCedula = sbSync.cedula || knownCedula;
              reconciledRef = sbSync.reference || knownReference;

              let invoiceMarkedPaid = sbSync.supabasePaymentUpdated;

              if (persistedStatus === 'APPROVED' && isSqlConfigured && reconciledCedula) {
                const sqlPaidRow = await markPaymentPaidByCedula(
                  reconciledCedula,
                  'bold-api-verify'
                ).catch(() => null);
                if (sqlPaidRow?.isPaid) {
                  invoiceMarkedPaid = true;
                }
              }

              upsertFallbackBoldConfirmation({
                candidates: [rawId, remotePaymentId].filter(Boolean),
                invoiceId: reconciledInvoiceId,
                cedula: reconciledCedula,
                reference: reconciledRef,
                status: persistedStatus,
                eventType: apiEventType,
                boldPaymentId: remotePaymentId,
                boldSubject: rawId,
                paymentMethod,
                cardBrand: '',
                webhookEventId: '',
                amountCop: safeAmountCop,
                currency,
                transactionDate,
                firestoreSynced: invoiceMarkedPaid,
              });

              if (isSqlConfigured) {
                const sqlRec = await recordBoldWebhookEvent({
                  webhookEventId: '',
                  eventType: apiEventType,
                  status: persistedStatus,
                  boldPaymentId: remotePaymentId,
                  boldSubject: rawId,
                  metadataReference: rawId,
                  paymentMethod,
                  cardBrand: '',
                  amountCop: safeAmountCop,
                  currency,
                  transactionDate,
                }).catch(() => null);
                if (invoiceMarkedPaid && sqlRec?.row?.id) {
                  await markBoldPaymentFirestoreSynced(sqlRec.row.id).catch(() => {});
                }
              }
            }

            res.json({
              found: true,
              source: 'bold_api',
              transactionId: rawId,
              status: normalizedStatus,
              rawStatus: String(rawStatus ?? ''),
              invoiceId: reconciledInvoiceId,
              cedula: reconciledCedula,
              reference: reconciledRef,
              amountCop: safeAmountCop,
              currency,
              paymentMethod,
              transactionDate,
            });
            return;
        }
      } catch (err) {
        console.error('Bold remote transaction status query failed:', err);
      }
    }

    if (localRow) {
      res.json({
        found: true,
        source: 'database',
        transactionId: rawId,
        status: normalizeBoldRemoteStatus(localRow.status),
        rawStatus: localRow.status,
        invoiceId: localRow.invoiceId,
        cedula: localRow.cedula || parsedFromId?.cedula || '',
        reference: localRow.reference || parsedFromId?.refSlug || rawId,
        amountCop: Number(localRow.amountCop) || 0,
        currency: localRow.currency || 'COP',
        paymentMethod: localRow.paymentMethod || '',
        transactionDate: localRow.transactionDate || localRow.updatedAt.toISOString(),
      });
      return;
    }

    if (sbRow) {
      res.json({
        found: true,
        source: 'supabase',
        transactionId: rawId,
        status: normalizeBoldRemoteStatus(sbRow.status),
        rawStatus: sbRow.status,
        invoiceId: sbRow.invoiceId,
        cedula: sbRow.cedula || parsedFromId?.cedula || '',
        reference: sbRow.reference || parsedFromId?.refSlug || rawId,
        amountCop: sbRow.amountCop,
        currency: 'COP',
        paymentMethod: sbRow.paymentMethod,
        transactionDate: sbRow.transactionDate,
      });
      return;
    }

    if (fallbackRow) {
      res.json({
        found: true,
        source: 'ledger',
        transactionId: rawId,
        status: normalizeBoldRemoteStatus(fallbackRow.status),
        rawStatus: fallbackRow.status,
        invoiceId: fallbackRow.invoiceId,
        cedula: fallbackRow.cedula || parsedFromId?.cedula || '',
        reference: fallbackRow.reference || parsedFromId?.refSlug || rawId,
        amountCop: fallbackRow.amountCop,
        currency: fallbackRow.currency || 'COP',
        paymentMethod: fallbackRow.paymentMethod,
        transactionDate: fallbackRow.transactionDate || fallbackRow.updatedAt,
      });
      return;
    }

    res.status(404).json({
      found: false,
      transactionId: rawId,
      cedula: parsedFromId?.cedula || '',
      reference: parsedFromId?.refSlug || '',
      error: 'No se encontró una transacción Bold con ese identificador.',
    });
  });

  // Server-to-server helper: check recent PENDING Bold sessions directly against Bold API
  // so payments are reconciled even if Bold's webhook was delayed or not configured yet
  const reconcilePendingBoldSessions = async (
    pendingSessions: {
      paymentLinkId: string;
      invoiceId: string;
      cedula: string;
      reference: string;
      amountCop: number;
      createdAt?: string;
    }[],
    maxChecks = 4
  ) => {
    const creds = await resolveBoldCredentials();
    if (!creds.apiKey || pendingSessions.length === 0) return;

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const recent = pendingSessions
      .filter((s) => {
        if (!s.paymentLinkId || !BOLD_TX_ID_REGEX.test(s.paymentLinkId)) return false;
        if (s.createdAt) {
          const ts = new Date(s.createdAt).getTime();
          if (Number.isFinite(ts) && ts < cutoffMs) return false;
        }
        return true;
      })
      .slice(0, maxChecks);

    if (recent.length === 0) return;

    await Promise.all(
      recent.map(async (session) => {
        const orderId = session.paymentLinkId;
        try {
          const remote = await queryBoldRemoteTransaction(orderId, creds.apiKey);
          if (!remote) return;
          const payload =
            remote.payload && typeof remote.payload === 'object'
              ? (remote.payload as Record<string, unknown>)
              : remote.data && typeof remote.data === 'object'
                ? (remote.data as Record<string, unknown>)
                : remote;
          const rawStatus =
            payload.payment_status ??
            payload.tx_status ??
            payload.transaction_status ??
            payload.status ??
            remote.payment_status ??
            remote.tx_status ??
            remote.status;
          const normalized = normalizeBoldRemoteStatus(rawStatus);
          if (normalized === 'PENDING') return;

          const apiEventType =
            normalized === 'APPROVED'
              ? 'API_RECONCILED_APPROVED'
              : normalized === 'VOIDED'
                ? 'API_RECONCILED_VOIDED'
                : normalized === 'EXPIRED'
                  ? 'API_RECONCILED_EXPIRED'
                  : 'API_RECONCILED_REJECTED';

          const totalObj =
            payload.amount && typeof payload.amount === 'object'
              ? (payload.amount as Record<string, unknown>)
              : null;
          const parsedAmt = Number(
            payload.total ??
              totalObj?.total_amount ??
              totalObj?.total ??
              payload.amount ??
              session.amountCop ??
              0
          );
          const safeAmt = Number.isFinite(parsedAmt) ? Math.max(0, Math.round(parsedAmt)) : 0;
          const currency = String(payload.currency ?? totalObj?.currency ?? 'COP');
          const paymentMethod = String(payload.payment_method ?? '').trim();
          const transactionDate = String(
            payload.transaction_date ?? payload.creation_date ?? new Date().toISOString()
          ).trim();
          const remotePaymentId = String(payload.payment_id ?? payload.transaction_id ?? '').trim();

          const persistedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' =
            normalized === 'APPROVED'
              ? 'APPROVED'
              : normalized === 'VOIDED'
                ? 'VOIDED'
                : normalized === 'EXPIRED'
                  ? 'EXPIRED'
                  : 'REJECTED';

          const sbSync = await mirrorConfirmedBoldToSupabase({
            candidates: [orderId, remotePaymentId].filter(Boolean),
            invoiceId: session.invoiceId,
            cedula: session.cedula,
            reference: session.reference,
            status: persistedStatus,
            eventType: apiEventType,
            boldPaymentId: remotePaymentId,
            boldSubject: orderId,
            paymentMethod,
            cardBrand: '',
            webhookEventId: '',
            amountCop: safeAmt,
            currency,
            transactionDate,
            updatedBy: 'bold-api-reconcile',
          });

          const resolvedCedula = sbSync.cedula || session.cedula;
          let invoiceMarkedPaid = sbSync.supabasePaymentUpdated;
          if (persistedStatus === 'APPROVED' && isSqlConfigured && resolvedCedula) {
            const sqlPaidRow = await markPaymentPaidByCedula(
              resolvedCedula,
              'bold-api-reconcile'
            ).catch(() => null);
            if (sqlPaidRow?.isPaid) {
              invoiceMarkedPaid = true;
            }
          }

          upsertFallbackBoldConfirmation({
            candidates: [orderId, remotePaymentId].filter(Boolean),
            invoiceId: sbSync.invoiceId || session.invoiceId,
            cedula: resolvedCedula,
            reference: sbSync.reference || session.reference,
            status: persistedStatus,
            eventType: apiEventType,
            boldPaymentId: remotePaymentId,
            boldSubject: orderId,
            paymentMethod,
            cardBrand: '',
            webhookEventId: '',
            amountCop: safeAmt,
            currency,
            transactionDate,
            firestoreSynced: invoiceMarkedPaid,
          });

          if (isSqlConfigured) {
            const sqlRec = await recordBoldWebhookEvent({
              webhookEventId: '',
              eventType: apiEventType,
              status: persistedStatus,
              boldPaymentId: remotePaymentId,
              boldSubject: orderId,
              metadataReference: orderId,
              paymentMethod,
              cardBrand: '',
              amountCop: safeAmt,
              currency,
              transactionDate,
            }).catch(() => null);
            if (invoiceMarkedPaid && sqlRec?.row?.id) {
              await markBoldPaymentFirestoreSynced(sqlRec.row.id).catch(() => {});
            }
          }
        } catch {
          // Non-fatal: skip transient Bold API timeout
        }
      })
    );
  };

  // PUBLIC: Exact-cedula Bold webhook status lookup (purely driven by Bold webhook events)
  app.get('/api/public/bold-status/:cedula', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanCedula = String(req.params.cedula ?? '').replace(/\D/g, '');
    if (!CEDULA_REGEX.test(cleanCedula)) {
      res.status(400).json({ error: 'Cédula inválida.' });
      return;
    }

    const sb = getServerSupabaseConfig();

    type PublicBoldEntry = {
      invoiceId: string;
      reference: string;
      paymentLinkId: string;
      paymentMethod: string;
      amountDisplay: string;
      transactionDate: string;
      status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'VOIDED' | 'EXPIRED';
    };

    const approvedList: PublicBoldEntry[] = [];
    const inProcessList: PublicBoldEntry[] = [];
    const cancelledList: PublicBoldEntry[] = [];
    const seenApproved = new Set<string>();
    const seenInProcess = new Set<string>();
    const seenCancelled = new Set<string>();

    const pushCategorized = (entry: PublicBoldEntry) => {
      const key = `${entry.invoiceId}|${entry.reference.toLowerCase()}|${entry.paymentLinkId}`;
      if (entry.status === 'APPROVED') {
        if (seenApproved.has(key)) return;
        seenApproved.add(key);
        approvedList.push(entry);
      } else if (entry.status === 'PENDING') {
        if (seenInProcess.has(key)) return;
        seenInProcess.add(key);
        inProcessList.push(entry);
      } else if (
        entry.status === 'REJECTED' ||
        entry.status === 'VOIDED' ||
        entry.status === 'EXPIRED'
      ) {
        if (seenCancelled.has(key)) return;
        seenCancelled.add(key);
        cancelledList.push(entry);
      }
    };

    const BOLD_IN_PROCESS_WINDOW_MS = 24 * 60 * 60 * 1000;
    const cutoffMs = Date.now() - BOLD_IN_PROCESS_WINDOW_MS;
    const isFreshWithin24h = (raw?: string | Date | null): boolean => {
      if (!raw) return false;
      if (raw instanceof Date) return !Number.isNaN(raw.getTime()) && raw.getTime() >= cutoffMs;
      const trimmed = String(raw).trim();
      if (!trimmed) return false;
      const parsed =
        Date.parse(trimmed) ||
        Date.parse(trimmed.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
      return Boolean(parsed) && !Number.isNaN(parsed) && parsed >= cutoffMs;
    };

    // 1. SQL rows (if Cloud SQL configured): APPROVED permanently; PENDING / REJECTED / VOIDED / EXPIRED within 24h
    if (isSqlConfigured) {
      try {
        const rows = await listBoldPaymentsByCedula(cleanCedula, 100);
        for (const row of rows) {
          const st = String(row.status || 'PENDING').toUpperCase();
          const ts = row.transactionDate || row.updatedAt.toISOString();
          if (st === 'APPROVED') {
            pushCategorized({
              invoiceId: row.invoiceId,
              reference: row.reference,
              paymentLinkId: row.paymentLinkId,
              paymentMethod: row.paymentMethod,
              amountDisplay: row.amountDisplay,
              transactionDate: ts,
              status: 'APPROVED',
            });
          } else if (
            (st === 'PENDING' || st === 'REJECTED' || st === 'VOIDED' || st === 'EXPIRED') &&
            isFreshWithin24h(row.updatedAt || row.transactionDate)
          ) {
            pushCategorized({
              invoiceId: row.invoiceId,
              reference: row.reference,
              paymentLinkId: row.paymentLinkId,
              paymentMethod: row.paymentMethod,
              amountDisplay: row.amountDisplay,
              transactionDate: row.updatedAt.toISOString(),
              status: st as 'PENDING' | 'REJECTED' | 'VOIDED' | 'EXPIRED',
            });
          }
        }
      } catch (error) {
        console.error('Public Bold SQL status lookup failed:', error);
      }
    }

    // 2. Supabase bold_payments rows
    if (sb) {
      try {
        const sbRes = await fetch(
          `${sb.url}/rest/v1/bold_payments?select=invoice_id,reference,payment_link_id,payment_method,amount_display,transaction_date,updated_at,status&cedula=eq.${encodeURIComponent(
            cleanCedula
          )}&order=updated_at.desc&limit=100`,
          {
            headers: {
              apikey: sb.serviceKey,
              Authorization: `Bearer ${sb.serviceKey}`,
            },
            signal: AbortSignal.timeout(6000),
          }
        );
        if (sbRes.ok) {
          const sbRows = (await sbRes.json().catch(() => [])) as Record<string, unknown>[];
          if (Array.isArray(sbRows)) {
            for (const row of sbRows) {
              const st = String(row.status ?? 'PENDING').toUpperCase();
              const effectiveTs = String(row.updated_at || row.transaction_date || '');
              if (st === 'APPROVED') {
                pushCategorized({
                  invoiceId: String(row.invoice_id ?? ''),
                  reference: String(row.reference ?? ''),
                  paymentLinkId: String(row.payment_link_id ?? ''),
                  paymentMethod: String(row.payment_method ?? ''),
                  amountDisplay: String(row.amount_display ?? ''),
                  transactionDate: String(row.transaction_date || row.updated_at || ''),
                  status: 'APPROVED',
                });
              } else if (
                (st === 'PENDING' || st === 'REJECTED' || st === 'VOIDED' || st === 'EXPIRED') &&
                isFreshWithin24h(effectiveTs)
              ) {
                pushCategorized({
                  invoiceId: String(row.invoice_id ?? ''),
                  reference: String(row.reference ?? ''),
                  paymentLinkId: String(row.payment_link_id ?? ''),
                  paymentMethod: String(row.payment_method ?? ''),
                  amountDisplay: String(row.amount_display ?? ''),
                  transactionDate: effectiveTs,
                  status: st as 'PENDING' | 'REJECTED' | 'VOIDED' | 'EXPIRED',
                });
              }
            }
          }
        }
      } catch {
        // Continue to fallback ledger
      }
    }

    // 3. Server-side fallback ledger
    for (const item of ensureFallbackLedgerLoaded()) {
      if (item.cedula !== cleanCedula) continue;
      const st = String(item.status || 'PENDING').toUpperCase();
      const effectiveTs = item.updatedAt || item.transactionDate || item.createdAt;
      if (st === 'APPROVED') {
        pushCategorized({
          invoiceId: item.invoiceId,
          reference: item.reference,
          paymentLinkId: item.paymentLinkId,
          paymentMethod: item.paymentMethod,
          amountDisplay: item.amountDisplay,
          transactionDate: item.transactionDate || effectiveTs,
          status: 'APPROVED',
        });
      } else if (
        (st === 'PENDING' || st === 'REJECTED' || st === 'VOIDED' || st === 'EXPIRED') &&
        isFreshWithin24h(effectiveTs)
      ) {
        pushCategorized({
          invoiceId: item.invoiceId,
          reference: item.reference,
          paymentLinkId: item.paymentLinkId,
          paymentMethod: item.paymentMethod,
          amountDisplay: item.amountDisplay,
          transactionDate: effectiveTs,
          status: st as 'PENDING' | 'REJECTED' | 'VOIDED' | 'EXPIRED',
        });
      }
    }

    res.json({ approved: approvedList, inProcess: inProcessList, cancelled: cancelledList });
  });

  // ADMIN: Toggle Bold Sandbox (Pruebas) mode for webhook signature validation (empty "" key per Bold docs)
  app.post(
    '/api/admin/bold-webhook-settings',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (typeof req.body?.sandboxMode !== 'boolean') {
        res.status(400).json({ error: 'El campo sandboxMode debe ser booleano.' });
        return;
      }
      const nextSandbox = setBoldSandboxMode(req.body.sandboxMode);
      res.json({ ok: true, sandboxMode: nextSandbox });
    }
  );

  // ADMIN: List all Bold checkout links & webhook confirmations + webhook endpoint metadata
  app.get('/api/admin/bold-payments', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const publicOrigin = resolvePublicOrigin(req);
    const webhookUrl = publicOrigin ? `${publicOrigin}/api/bold/webhook` : '/api/bold/webhook';
    const sandboxMode = isBoldSandboxEnabled();
    const creds = await resolveBoldCredentials(false, false);
    const config = {
      apiKeyConfigured: Boolean(creds.apiKey && creds.secretKey),
      webhookSecretConfigured: Boolean(creds.webhookSecret || creds.secretKey || sandboxMode),
      sandboxMode,
      webhookUrl,
      buttonReady: creds.buttonReady,
      apiScope: creds.apiScope,
      webhookLooksLikeUrl: creds.diagnostics.webhookLooksLikeUrl,
      keyWarning: creds.lastError || undefined,
    };

    try {
      if (isSqlConfigured) {
        const initialRows = await listAllBoldPayments(300);
        const pendingSql = initialRows
          .filter((r) => r.status === 'PENDING' && r.paymentLinkId)
          .slice(0, 5)
          .map((r) => ({
            paymentLinkId: r.paymentLinkId,
            invoiceId: r.invoiceId,
            cedula: r.cedula,
            reference: r.reference,
            amountCop: Number(r.amountCop) || 0,
            createdAt: r.createdAt.toISOString(),
          }));
        if (pendingSql.length > 0) {
          await reconcilePendingBoldSessions(pendingSql, 5);
        }
        const rows = pendingSql.length > 0 ? await listAllBoldPayments(300) : initialRows;
        res.json({
          items: rows.map(serializeBoldPayment),
          config,
        });
        return;
      }

      const sb = getServerSupabaseConfig();
      if (sb) {
        const fetchSbRows = async () => {
          const sbRes = await fetch(
            `${sb.url}/rest/v1/bold_payments?select=*&order=updated_at.desc&limit=300`,
            {
              headers: {
                apikey: sb.serviceKey,
                Authorization: `Bearer ${sb.serviceKey}`,
              },
              signal: AbortSignal.timeout(6000),
            }
          );
          if (!sbRes.ok) return null;
          const rows = (await sbRes.json().catch(() => [])) as Record<string, unknown>[];
          return Array.isArray(rows) ? rows : [];
        };

        let sbRows = await fetchSbRows();
        if (sbRows) {
          const pendingSb = sbRows
            .filter((r) => String(r.status ?? '') === 'PENDING' && String(r.payment_link_id ?? ''))
            .slice(0, 5)
            .map((r) => ({
              paymentLinkId: String(r.payment_link_id ?? ''),
              invoiceId: String(r.invoice_id ?? ''),
              cedula: String(r.cedula ?? ''),
              reference: String(r.reference ?? ''),
              amountCop: Number(r.amount_cop) || 0,
              createdAt: String(r.created_at ?? ''),
            }));
          if (pendingSb.length > 0) {
            await reconcilePendingBoldSessions(pendingSb, 5);
            const refreshed = await fetchSbRows();
            if (refreshed) sbRows = refreshed;
          }

          const mapped = sbRows.map((row) => ({
            id: Number(row.id) || 0,
            paymentLinkId: String(row.payment_link_id ?? ''),
            checkoutUrl: String(row.checkout_url ?? ''),
            invoiceId: String(row.invoice_id ?? ''),
            storageMode: String(row.storage_mode ?? 'multi'),
            cedula: String(row.cedula ?? ''),
            reference: String(row.reference ?? ''),
            concept: String(row.concept ?? ''),
            amountDisplay: String(row.amount_display ?? ''),
            amountCop: Number(row.amount_cop) || 0,
            currency: String(row.currency ?? 'COP'),
            status: String(row.status ?? 'PENDING'),
            eventType: String(row.event_type ?? ''),
            boldPaymentId: String(row.bold_payment_id ?? ''),
            boldSubject: String(row.bold_subject ?? ''),
            paymentMethod: String(row.payment_method ?? ''),
            cardBrand: String(row.card_brand ?? ''),
            webhookEventId: String(row.webhook_event_id ?? ''),
            transactionDate: String(row.transaction_date ?? ''),
            firestoreSynced: Boolean(row.firestore_synced),
            createdAt: String(row.created_at ?? new Date().toISOString()),
            updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
          }));
          res.json({ items: mapped, config });
          return;
        }
      }

      const pendingFallback = ensureFallbackLedgerLoaded()
        .filter((i) => i.status === 'PENDING' && i.paymentLinkId)
        .slice(0, 5)
        .map((i) => ({
          paymentLinkId: i.paymentLinkId,
          invoiceId: i.invoiceId,
          cedula: i.cedula,
          reference: i.reference,
          amountCop: i.amountCop,
          createdAt: i.createdAt,
        }));
      if (pendingFallback.length > 0) {
        await reconcilePendingBoldSessions(pendingFallback, 5);
      }

      res.json({
        items: ensureFallbackLedgerLoaded().slice(0, 300),
        config,
      });
    } catch (error) {
      console.error('Admin Bold payments list failed:', error);
      res.json({
        items: ensureFallbackLedgerLoaded().slice(0, 300),
        config,
      });
    }
  });

  // ADMIN: Mark a webhook-confirmed Bold payment as synchronized with Firestore invoices
  app.post(
    '/api/admin/bold-payments/:id/sync',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const numericId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isInteger(numericId) || numericId <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      try {
        if (isSqlConfigured) {
          const updated = await markBoldPaymentFirestoreSynced(numericId);
          if (!updated) {
            res.status(404).json({ error: 'Transacción Bold no encontrada.' });
            return;
          }
          res.json({ item: serializeBoldPayment(updated) });
          return;
        }

        const sb = getServerSupabaseConfig();
        if (sb) {
          const sbRes = await fetch(
            `${sb.url}/rest/v1/bold_payments?id=eq.${numericId}`,
            {
              method: 'PATCH',
              headers: {
                apikey: sb.serviceKey,
                Authorization: `Bearer ${sb.serviceKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              },
              body: JSON.stringify({ firestore_synced: true }),
              signal: AbortSignal.timeout(6000),
            }
          );
          if (sbRes.ok) {
            const rows = (await sbRes.json().catch(() => [])) as Record<string, unknown>[];
            const row = Array.isArray(rows) ? rows[0] : undefined;
            if (row) {
              res.json({
                item: {
                  id: Number(row.id) || numericId,
                  paymentLinkId: String(row.payment_link_id ?? ''),
                  checkoutUrl: String(row.checkout_url ?? ''),
                  invoiceId: String(row.invoice_id ?? ''),
                  storageMode: String(row.storage_mode ?? 'multi'),
                  cedula: String(row.cedula ?? ''),
                  reference: String(row.reference ?? ''),
                  concept: String(row.concept ?? ''),
                  amountDisplay: String(row.amount_display ?? ''),
                  amountCop: Number(row.amount_cop) || 0,
                  currency: String(row.currency ?? 'COP'),
                  status: String(row.status ?? 'APPROVED'),
                  eventType: String(row.event_type ?? ''),
                  boldPaymentId: String(row.bold_payment_id ?? ''),
                  boldSubject: String(row.bold_subject ?? ''),
                  paymentMethod: String(row.payment_method ?? ''),
                  cardBrand: String(row.card_brand ?? ''),
                  webhookEventId: String(row.webhook_event_id ?? ''),
                  transactionDate: String(row.transaction_date ?? ''),
                  firestoreSynced: true,
                  createdAt: String(row.created_at ?? new Date().toISOString()),
                  updatedAt: String(row.updated_at ?? new Date().toISOString()),
                },
              });
              return;
            }
          }
        }

        const ledgerItem = ensureFallbackLedgerLoaded().find((i) => i.id === numericId);
        if (ledgerItem) {
          ledgerItem.firestoreSynced = true;
          ledgerItem.updatedAt = new Date().toISOString();
          persistFallbackLedger();
          res.json({ item: ledgerItem });
          return;
        }

        res.status(404).json({ error: 'Transacción Bold no encontrada.' });
      } catch (error) {
        console.error('Mark Bold payment synced failed:', error);
        res.status(500).json({ error: 'No se pudo actualizar el estado de sincronización.' });
      }
    }
  );

  // ADMIN: Password-verified deletion of Bold payment ledger record(s)
  app.post(
    '/api/admin/bold-payments/delete',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawIds: unknown[] = Array.isArray(req.body?.ids)
        ? req.body.ids
        : req.body?.id !== undefined
          ? [req.body.id]
          : [];

      const safeIds = Array.from(
        new Set(
          rawIds
            .map((v) => Number.parseInt(String(v), 10))
            .filter((n) => Number.isInteger(n) && n > 0)
        )
      ).slice(0, 300);

      if (safeIds.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos un registro válido de Pagos Bold.' });
        return;
      }

      const passwordOk = await verifyBoldDeletePassword(rawPassword);
      if (!passwordOk) {
        res.status(403).json({ error: 'Contraseña incorrecta. No se eliminó ningún registro.' });
        return;
      }

      try {
        const deletedIdSet = new Set<number>();

        if (isSqlConfigured) {
          const deletedSql = await deleteBoldPaymentsByIds(safeIds);
          for (const row of deletedSql) {
            deletedIdSet.add(row.id);
          }
        }

        const sb = getServerSupabaseConfig();
        if (sb) {
          const sbRes = await fetch(
            `${sb.url}/rest/v1/bold_payments?id=in.(${safeIds.join(',')})`,
            {
              method: 'DELETE',
              headers: {
                apikey: sb.serviceKey,
                Authorization: `Bearer ${sb.serviceKey}`,
                Prefer: 'return=representation',
              },
              signal: AbortSignal.timeout(8000),
            }
          );
          if (sbRes.ok) {
            const rows = (await sbRes.json().catch(() => [])) as Record<string, unknown>[];
            if (Array.isArray(rows)) {
              for (const row of rows) {
                const rid = Number(row.id);
                if (Number.isInteger(rid) && rid > 0) {
                  deletedIdSet.add(rid);
                }
              }
            }
          }
        }

        const fallbackItems = ensureFallbackLedgerLoaded();
        const idLookup = new Set(safeIds);
        let removedFromFallback = false;
        for (let i = fallbackItems.length - 1; i >= 0; i -= 1) {
          if (idLookup.has(fallbackItems[i].id)) {
            deletedIdSet.add(fallbackItems[i].id);
            fallbackItems.splice(i, 1);
            removedFromFallback = true;
          }
        }
        if (removedFromFallback) {
          persistFallbackLedger();
        }

        if (deletedIdSet.size === 0) {
          res.status(404).json({ error: 'No se encontró el registro de Pagos Bold para eliminar.' });
          return;
        }

        const deletedIds = Array.from(deletedIdSet);
        const actor = formatActorLabel(req);
        await recordAuditLog({
          action: 'ELIMINAR',
          module: 'PAGOS',
          targetKey: deletedIds.length === 1 ? `bold#${deletedIds[0]}` : `${deletedIds.length} bold`,
          actor,
          summary: `Eliminó ${deletedIds.length} registro(s) en Pagos Bold con verificación de contraseña`,
          details: `IDs eliminados: ${deletedIds.slice(0, 20).join(', ')}${
            deletedIds.length > 20 ? ` (+${deletedIds.length - 20} más)` : ''
          }`,
          ...extractAuditContext(req),
        });

        res.json({ ok: true, deletedIds });
      } catch (error) {
        console.error('Delete Bold payment failed:', error);
        res.status(500).json({ error: 'No se pudo eliminar el registro de Pagos Bold.' });
      }
    }
  );

  // Firebase Auth user verification & Cloud SQL user sync
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = req.user?.email?.trim().toLowerCase() ?? '';
    const isAdmin = req.user?.email_verified === true && email === PRIMARY_ADMIN_EMAIL;

    const auditContext = isAdmin ? extractAuditContext(req) : undefined;

    if (isAdmin && req.query.auditLogin === '1' && auditContext) {
      await recordAuditLog({
        action: 'INICIO_SESION',
        module: 'ACCESO',
        targetKey: email,
        actor: email,
        summary: 'Inició sesión en el panel administrativo mediante Google autorizado',
        details: 'Autenticación verificada con Firebase Auth',
        ...auditContext,
      });
    }

    res.json({
      uid: req.user?.uid,
      email,
      isAdmin,
      ...(auditContext ? { auditContext } : {}),
    });
  });

  // ADMIN: Return real server-detected IP, approximate location, and device metadata for Firestore audit entries
  app.get('/api/admin/audit-context', requireAdmin, (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      actor: formatActorLabel(req),
      ...extractAuditContext(req),
    });
  });

  // Admin auth status
  app.get('/api/admin/status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const configured = await isAdminConfigured();
      const authenticated = await isAuthenticatedAdminRequest(req);
      res.json({ configured, authenticated });
    } catch (error) {
      console.error('Admin status check failed:', error);
      res.status(500).json({ error: 'No se pudo verificar el estado de acceso.' });
    }
  });

  // One-time atomic first-run admin credential claim when env vars are unset
  app.post('/api/admin/setup', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (await isAdminConfigured()) {
        res.status(409).json({ error: 'El acceso administrativo ya se encuentra configurado.' });
        return;
      }

      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (
        username.length < 4 ||
        username.length > 80 ||
        password.length < 6 ||
        password.length > 128
      ) {
        res.status(400).json({
          error: 'Ingresa un usuario (mín. 4 caracteres) y una contraseña válida (mín. 6 caracteres).',
        });
        return;
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const usernameHash = scryptDigest(username, salt).toString('hex');
      const passwordHash = scryptDigest(password, salt).toString('hex');
      const claimed = await claimAdminCredentialsOnce(salt, usernameHash, passwordHash);

      if (!claimed) {
        res.status(409).json({ error: 'El acceso administrativo ya fue configurado.' });
        return;
      }

      const token = createSessionToken();
      await recordAuditLog({
        action: 'INICIO_SESION',
        module: 'ACCESO',
        targetKey: 'Configuración inicial',
        actor: 'admin-panel',
        summary: 'Activó credenciales administrativas e inició sesión',
        details: 'Primer ingreso al panel administrativo',
        ...extractAuditContext(req),
      });

      res.status(201).json({ ok: true, token });
    } catch (error) {
      console.error('Admin setup failed:', error);
      res.status(500).json({ error: 'No se pudo completar la configuración inicial.' });
    }
  });

  // Admin login
  app.post('/api/admin/login', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
      });
      return;
    }

    try {
      if (!(await isAdminConfigured())) {
        res.status(400).json({ error: 'Primero configura las credenciales administrativas.' });
        return;
      }

      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (!username || !password || username.length > 128 || password.length > 128) {
        res.status(400).json({ error: 'Usuario y contraseña requeridos.' });
        return;
      }

      const ok = await verifyCredentials(username, password);
      if (!ok) {
        res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
        return;
      }

      loginAttempts.delete(clientIp);
      const token = createSessionToken();

      await recordAuditLog({
        action: 'INICIO_SESION',
        module: 'ACCESO',
        targetKey: 'Panel administrativo',
        actor: 'admin-panel',
        summary: 'Inició sesión en el panel administrativo',
        details: 'Acceso verificado con credenciales administrativas',
        ...extractAuditContext(req),
      });

      res.json({ ok: true, token });
    } catch (error) {
      console.error('Admin login failed:', error);
      res.status(500).json({ error: 'No se pudo verificar el acceso en este momento.' });
    }
  });

  // Admin logout
  app.post('/api/admin/logout', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const wasValid = token ? isValidSessionToken(token) : false;
    if (token) {
      activeSessions.delete(token);
    }

    if (wasValid) {
      await recordAuditLog({
        action: 'CIERRE_SESION',
        module: 'ACCESO',
        targetKey: 'Panel administrativo',
        actor: 'admin-panel',
        summary: 'Cerró sesión en el panel administrativo',
        details: 'Sesión finalizada manualmente',
        ...extractAuditContext(req),
      });
    }

    res.json({ ok: true });
  });

  // PUBLIC: Exact-cedula payment lookup (no public list endpoint to prevent enumeration)
  app.get('/api/public/payments/:cedula', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawCedula = String(req.params.cedula ?? '').replace(/\D/g, '');
    if (!CEDULA_REGEX.test(rawCedula)) {
      res.status(400).json({
        error: 'Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).',
      });
      return;
    }

    try {
      const record = await getPaymentByCedula(rawCedula);
      if (!record) {
        res.status(404).json({ found: false, payment: null });
        return;
      }
      res.json({ found: true, payment: serializePayment(record) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo consultar el estado de pago.';
      res.status(500).json({ error: message });
    }
  });

  // PUBLIC: Published Paz y Salvo catalog
  app.get('/api/public/paz-y-salvos', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await listPublishedPazYSalvos();
      res.json({ items: rows.map(serializePazYSalvo) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo cargar el listado de Paz y Salvo.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: List audit logs
  app.get('/api/admin/audit-logs', requireAdmin, async (_req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await listAuditLogs(200);
      res.json({ items: rows.map(serializeAuditLog) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo cargar el historial de auditoría.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Record CSV report export in audit trail
  app.post('/api/admin/audit-logs/export', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawModule = String(req.body?.module ?? '').trim().toUpperCase();
    const allowedModules = new Set(['PAGOS', 'PAZ_Y_SALVO', 'AUDITORIA']);
    if (!allowedModules.has(rawModule)) {
      res.status(400).json({ error: 'Módulo de exportación inválido.' });
      return;
    }

    const recordCount = Number.parseInt(String(req.body?.recordCount ?? '0'), 10);
    const safeCount = Number.isInteger(recordCount) && recordCount >= 0 ? recordCount : 0;
    const moduleTyped = rawModule as 'PAGOS' | 'PAZ_Y_SALVO' | 'AUDITORIA';
    const moduleLabel =
      moduleTyped === 'PAGOS'
        ? 'Pagos'
        : moduleTyped === 'PAZ_Y_SALVO'
        ? 'Paz y Salvo'
        : 'Auditoría';

    try {
      const actor = formatActorLabel(req);
      await recordAuditLog({
        action: 'EXPORTAR',
        module: moduleTyped,
        targetKey: `Reporte CSV (${safeCount} reg.)`,
        actor,
        summary: `Exportó reporte CSV de ${moduleLabel}`,
        details: `Total de registros exportados: ${safeCount}`,
        ...extractAuditContext(req),
      });
      res.status(201).json({ ok: true });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo registrar la exportación.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Password-verified deletion of admin audit history (SQL + Supabase + verifies passcode for Firestore)
  app.post('/api/admin/audit-logs/delete', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const passwordOk = await verifyBoldDeletePassword(rawPassword);
    if (!passwordOk) {
      res.status(403).json({ error: 'Contraseña incorrecta. No se eliminó el historial.' });
      return;
    }

    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const numericIds = rawIds
      .map((v) => Number.parseInt(String(v), 10))
      .filter((n) => Number.isInteger(n) && n > 0);
    const uuidIds = rawIds
      .map((v) => String(v ?? '').trim())
      .filter((v) => UUID_REGEX.test(v));
    const deleteAll = rawIds.length === 0 || req.body?.all === true;

    try {
      let deletedCount = 0;

      if (isSqlConfigured) {
        if (deleteAll) {
          deletedCount += await deleteAuditLogs();
        } else if (numericIds.length > 0) {
          deletedCount += await deleteAuditLogs(numericIds);
        }
      }

      const sb = getServerSupabaseConfig();
      if (sb) {
        const deleteUrl = deleteAll
          ? `${sb.url}/rest/v1/audit_logs?id=not.is.null`
          : uuidIds.length > 0
            ? `${sb.url}/rest/v1/audit_logs?id=in.(${uuidIds.join(',')})`
            : '';
        if (deleteUrl) {
          const sbRes = await fetch(deleteUrl, {
            method: 'DELETE',
            headers: {
              apikey: sb.serviceKey,
              Authorization: `Bearer ${sb.serviceKey}`,
              Prefer: 'return=representation',
            },
            signal: AbortSignal.timeout(8000),
          });
          if (sbRes.ok) {
            const rows = (await sbRes.json().catch(() => [])) as unknown[];
            if (Array.isArray(rows)) {
              deletedCount += rows.length;
            }
          }
        }
      }

      res.json({ ok: true, deletedCount });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo eliminar el historial de auditoría.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: List all registered payments
  app.get('/api/admin/payments', requireAdmin, async (_req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await listPayments();
      res.json({ items: rows.map(serializePayment) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudieron cargar los pagos registrados.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Create or update payment record by cedula
  app.post('/api/admin/payments', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanCedula = String(req.body?.cedula ?? '').replace(/\D/g, '');
    const cleanRef =
      typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 60) : '';
    const cleanAmount =
      typeof req.body?.amount === 'string' ? req.body.amount.trim().slice(0, 40) : '';
    const cleanConcept =
      typeof req.body?.concept === 'string' ? req.body.concept.trim().slice(0, 160) : '';
    const isPaid = Boolean(req.body?.isPaid);
    const hasDueDate = Boolean(req.body?.hasDueDate);
    const cleanDueDate =
      hasDueDate && typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : '';

    if (!CEDULA_REGEX.test(cleanCedula)) {
      res.status(400).json({
        error: 'Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).',
      });
      return;
    }

    if (!cleanRef) {
      res.status(400).json({ error: 'Ingresa el número de referencia del pago.' });
      return;
    }

    if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
      res.status(400).json({
        error: 'Selecciona una fecha límite válida o marca la opción "Sin fecha límite".',
      });
      return;
    }

    try {
      const actor = formatActorLabel(req);
      const auditCtx = extractAuditContext(req);
      const existing = await getPaymentByCedula(cleanCedula);
      const saved = await upsertPayment({
        cedula: cleanCedula,
        reference: cleanRef,
        amount: cleanAmount,
        concept: cleanConcept,
        isPaid,
        hasDueDate,
        dueDate: hasDueDate ? cleanDueDate : '',
        updatedBy: actor,
      });

      if (existing) {
        const changes: string[] = [];
        if (existing.reference !== saved.reference) {
          changes.push(`Ref: ${existing.reference} → ${saved.reference}`);
        }
        if (existing.amount !== saved.amount) {
          changes.push(`Valor: ${existing.amount || 'Sin valor'} → ${saved.amount || 'Sin valor'}`);
        }
        if (existing.concept !== saved.concept) {
          changes.push(
            `Concepto: ${existing.concept || 'Sin concepto'} → ${saved.concept || 'Sin concepto'}`
          );
        }
        if (existing.isPaid !== saved.isPaid) {
          changes.push(
            `Estado: ${existing.isPaid ? 'Pagado' : 'Pendiente'} → ${
              saved.isPaid ? 'Pagado' : 'Pendiente'
            }`
          );
        }
        const prevDue = existing.hasDueDate ? existing.dueDate : 'Sin fecha límite';
        const nextDue = saved.hasDueDate ? saved.dueDate : 'Sin fecha límite';
        if (prevDue !== nextDue) {
          changes.push(`Fecha límite: ${prevDue} → ${nextDue}`);
        }

        await recordAuditLog({
          action: 'EDITAR',
          module: 'PAGOS',
          targetKey: cleanCedula,
          actor,
          summary: `Editó el registro de pago de la cédula ${cleanCedula}`,
          details:
            changes.length > 0
              ? changes.join(' · ')
              : `Guardó sin cambios visibles (Ref: ${saved.reference})`,
          ...auditCtx,
        });
      } else {
        await recordAuditLog({
          action: 'CREAR',
          module: 'PAGOS',
          targetKey: cleanCedula,
          actor,
          summary: `Registró un pago para la cédula ${cleanCedula}`,
          details: `Ref: ${saved.reference} · Estado: ${
            saved.isPaid ? 'Pagado' : 'Pendiente por pagar'
          }${saved.amount ? ` · Valor: ${saved.amount}` : ''} · ${
            saved.hasDueDate ? `Fecha límite: ${saved.dueDate}` : 'Sin fecha límite'
          }`,
          ...auditCtx,
        });
      }

      res.status(200).json({ payment: serializePayment(saved) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo guardar el registro de pago.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Bulk import payments from template rows
  app.post('/api/admin/payments/bulk', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
    if (!rows || rows.length === 0) {
      res.status(400).json({ error: 'El archivo no contiene filas válidas para cargar.' });
      return;
    }
    if (rows.length > MAX_BULK_ROWS) {
      res.status(400).json({
        error: `Solo se permiten hasta ${MAX_BULK_ROWS} registros por archivo.`,
      });
      return;
    }

    const actor = formatActorLabel(req);
    const auditCtx = extractAuditContext(req);
    let createdCount = 0;
    let updatedCount = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < rows.length; i += 1) {
        const raw = rows[i] as Record<string, unknown>;
        const rowNum = i + 2;
        const cleanCedula = String(raw?.cedula ?? '').replace(/\D/g, '');
        const cleanRef = String(raw?.reference ?? '').trim().slice(0, 60);
        const cleanAmount = String(raw?.amount ?? '').trim().slice(0, 40);
        const cleanConcept = String(raw?.concept ?? '').trim().slice(0, 160);
        const isPaid = parsePaidFlag(raw?.isPaid);
        const rawDue = String(raw?.dueDate ?? '').trim();
        const normalizedDue = rawDue.toLowerCase();
        const noDate =
          !rawDue ||
          normalizedDue === 'sin fecha' ||
          normalizedDue === 'sin fecha limite' ||
          normalizedDue === 'sin fecha límite' ||
          normalizedDue === 'n/a' ||
          normalizedDue === '-';

        if (!CEDULA_REGEX.test(cleanCedula)) {
          errors.push(`Fila ${rowNum}: cédula inválida.`);
          continue;
        }
        if (!cleanRef) {
          errors.push(`Fila ${rowNum} (C.C. ${cleanCedula}): falta la referencia.`);
          continue;
        }
        if (!noDate && !DATE_REGEX.test(rawDue)) {
          errors.push(
            `Fila ${rowNum} (C.C. ${cleanCedula}): fecha límite debe usar formato AAAA-MM-DD o dejarse vacía.`
          );
          continue;
        }

        const existed = await getPaymentByCedula(cleanCedula);
        await upsertPayment({
          cedula: cleanCedula,
          reference: cleanRef,
          amount: cleanAmount,
          concept: cleanConcept,
          isPaid,
          hasDueDate: !noDate,
          dueDate: noDate ? '' : rawDue,
          updatedBy: actor,
        });

        if (existed) {
          updatedCount += 1;
        } else {
          createdCount += 1;
        }
      }

      const processed = createdCount + updatedCount;
      if (processed > 0) {
        await recordAuditLog({
          action: 'CARGA_MASIVA',
          module: 'PAGOS',
          targetKey: `${processed} usuario(s)`,
          actor,
          summary: `Cargó masivamente ${processed} registro(s) en Pagos`,
          details: `Nuevos: ${createdCount} · Actualizados: ${updatedCount} · Omitidos: ${errors.length}`,
          ...auditCtx,
        });
      }

      const allPayments = await listPayments();
      res.json({
        createdCount,
        updatedCount,
        skippedCount: errors.length,
        errors: errors.slice(0, 10),
        items: allPayments.map(serializePayment),
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo completar la carga masiva de pagos.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Toggle payment paid status
  app.patch(
    '/api/admin/payments/:cedula/toggle',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const cleanCedula = String(req.params.cedula ?? '').replace(/\D/g, '');
      if (!CEDULA_REGEX.test(cleanCedula)) {
        res.status(400).json({ error: 'Cédula inválida.' });
        return;
      }

      try {
        const actor = formatActorLabel(req);
        const result = await togglePaymentPaid(cleanCedula, actor);
        if (!result) {
          res.status(404).json({ error: 'Registro de pago no encontrado.' });
          return;
        }

        await recordAuditLog({
          action: 'CAMBIAR_ESTADO',
          module: 'PAGOS',
          targetKey: cleanCedula,
          actor,
          summary: `Cambió el estado de pago de la cédula ${cleanCedula}`,
          details: `${result.previous.isPaid ? 'Pagado' : 'Pendiente por pagar'} → ${
            result.updated.isPaid ? 'Pagado' : 'Pendiente por pagar'
          } · Ref: ${result.updated.reference}`,
          ...extractAuditContext(req),
        });

        res.json({ payment: serializePayment(result.updated) });
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'No se pudo actualizar el estado del pago.';
        res.status(500).json({ error: message });
      }
    }
  );

  // ADMIN: Delete payment record
  app.delete('/api/admin/payments/:cedula', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanCedula = String(req.params.cedula ?? '').replace(/\D/g, '');
    if (!CEDULA_REGEX.test(cleanCedula)) {
      res.status(400).json({ error: 'Cédula inválida.' });
      return;
    }

    try {
      const actor = formatActorLabel(req);
      const deleted = await deletePaymentByCedula(cleanCedula);
      if (deleted) {
        await recordAuditLog({
          action: 'ELIMINAR',
          module: 'PAGOS',
          targetKey: cleanCedula,
          actor,
          summary: `Eliminó el registro de pago de la cédula ${cleanCedula}`,
          details: `Ref: ${deleted.reference} · Estado anterior: ${
            deleted.isPaid ? 'Pagado' : 'Pendiente por pagar'
          }${deleted.amount ? ` · Valor: ${deleted.amount}` : ''}`,
          ...extractAuditContext(req),
        });
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo eliminar el registro de pago.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Fetch external public Google Drive / Google Sheets workbook securely (SSRF-hardened)
  app.post('/api/admin/fetch-drive-file', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 1000) {
      res.status(400).json({ error: 'Ingresa un enlace válido de Google Drive o Google Sheets.' });
      return;
    }

    let parsedInput: URL;
    try {
      parsedInput = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'El enlace ingresado no es una URL válida.' });
      return;
    }

    if (parsedInput.protocol !== 'https:') {
      res.status(400).json({ error: 'El enlace debe comenzar con https://.' });
      return;
    }

    const inputHost = parsedInput.hostname.toLowerCase();
    const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,120}$/;
    const PUB_ID_RE = /^2PACX-[A-Za-z0-9_-]{10,140}$/;
    const GID_RE = /^[0-9]{1,20}$/;

    const rawGid =
      parsedInput.searchParams.get('gid') ||
      (/(?:^|[#&])gid=(\d{1,20})/.exec(parsedInput.hash)?.[1] ?? '');
    const safeGid = GID_RE.test(rawGid) ? rawGid : '';

    const candidateUrls: string[] = [];
    let suggestedName = 'archivo_google_drive.xlsx';

    if (inputHost === 'docs.google.com') {
      const pubMatch = /^\/spreadsheets\/d\/e\/(2PACX-[A-Za-z0-9_-]{10,140})(?:\/|$)/.exec(
        parsedInput.pathname
      );
      const sheetMatch = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(
        parsedInput.pathname
      );
      if (pubMatch && PUB_ID_RE.test(pubMatch[1])) {
        const pubId = pubMatch[1];
        const gidPart = safeGid ? `&gid=${safeGid}&single=true` : '';
        candidateUrls.push(
          `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=xlsx${gidPart}`,
          `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=csv${gidPart}`
        );
      } else if (sheetMatch && DRIVE_ID_RE.test(sheetMatch[1])) {
        const fileId = sheetMatch[1];
        const gidPart = safeGid ? `&gid=${safeGid}` : '';
        candidateUrls.push(
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx${gidPart}`,
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=csv${gidPart}`
        );
      }
    } else if (inputHost === 'drive.google.com' || inputHost === 'drive.usercontent.google.com') {
      const pathMatch = /^\/file\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(parsedInput.pathname);
      const queryId = parsedInput.searchParams.get('id') || '';
      const fileId = pathMatch?.[1] || queryId;
      if (fileId && DRIVE_ID_RE.test(fileId)) {
        candidateUrls.push(
          `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`,
          `https://drive.google.com/uc?export=download&id=${fileId}`,
          `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`
        );
      }
    }

    if (candidateUrls.length === 0) {
      res.status(400).json({
        error:
          'Solo se admiten enlaces oficiales de Google Drive o Google Sheets (drive.google.com o docs.google.com/spreadsheets).',
      });
      return;
    }

    const isAllowedRedirectHost = (hostname: string): boolean => {
      const h = hostname.toLowerCase();
      if (h === 'accounts.google.com') return false;
      return (
        h === 'drive.google.com' ||
        h === 'docs.google.com' ||
        h === 'drive.usercontent.google.com' ||
        h.endsWith('.googleusercontent.com') ||
        h.endsWith('.docs.google.com') ||
        h.endsWith('.drive.google.com')
      );
    };

    const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

    const fetchWithVerifiedRedirects = async (
      startUrl: string
    ): Promise<{ buffer: Buffer; filename: string; isHtml: boolean; privateAccess: boolean }> => {
      let currentUrl = startUrl;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);

      try {
        for (let hop = 0; hop < 5; hop += 1) {
          const parsedHop = new URL(currentUrl);
          if (parsedHop.protocol !== 'https:' || !isAllowedRedirectHost(parsedHop.hostname)) {
            return {
              buffer: Buffer.alloc(0),
              filename: suggestedName,
              isHtml: false,
              privateAccess: parsedHop.hostname.toLowerCase() === 'accounts.google.com',
            };
          }

          const upstream = await fetch(parsedHop.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': 'FundacionULEP-SpreadsheetImporter/1.0',
            },
          });

          if (upstream.status >= 300 && upstream.status < 400) {
            const location = upstream.headers.get('location');
            if (!location) break;
            const nextUrl = new URL(location, parsedHop);
            if (nextUrl.hostname.toLowerCase() === 'accounts.google.com') {
              return { buffer: Buffer.alloc(0), filename: suggestedName, isHtml: true, privateAccess: true };
            }
            currentUrl = nextUrl.toString();
            continue;
          }

          if (!upstream.ok) {
            return {
              buffer: Buffer.alloc(0),
              filename: suggestedName,
              isHtml: false,
              privateAccess: upstream.status === 401 || upstream.status === 403,
            };
          }

          const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
          const disposition = upstream.headers.get('content-disposition') || '';
          const utf8Name = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
          const plainName = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
          let resolvedName = suggestedName;
          if (utf8Name) {
            try {
              resolvedName = decodeURIComponent(utf8Name);
            } catch {
              resolvedName = suggestedName;
            }
          } else if (plainName) {
            resolvedName = plainName;
          } else if (contentType.includes('text/csv')) {
            resolvedName = 'archivo_google_drive.csv';
          }
          resolvedName = resolvedName.replace(/[^\w.\-() ]+/g, '_').slice(0, 120) || suggestedName;

          const reader = upstream.body?.getReader();
          const chunks: Buffer[] = [];
          let total = 0;

          if (reader) {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                total += value.byteLength;
                if (total > MAX_BYTES) {
                  await reader.cancel();
                  throw new Error('FILE_TOO_LARGE');
                }
                chunks.push(Buffer.from(value));
              }
            }
          } else {
            const arr = await upstream.arrayBuffer();
            if (arr.byteLength > MAX_BYTES) {
              throw new Error('FILE_TOO_LARGE');
            }
            chunks.push(Buffer.from(arr));
          }

          const fullBuf = Buffer.concat(chunks);
          const headText = fullBuf.subarray(0, Math.min(fullBuf.length, 512)).toString('utf8').trim().toLowerCase();
          const looksHtml =
            contentType.includes('text/html') ||
            headText.startsWith('<!doctype html') ||
            headText.startsWith('<html');

          return {
            buffer: fullBuf,
            filename: resolvedName,
            isHtml: looksHtml,
            privateAccess: looksHtml && headText.includes('accounts.google.com'),
          };
        }
      } finally {
        clearTimeout(timeout);
      }

      return { buffer: Buffer.alloc(0), filename: suggestedName, isHtml: false, privateAccess: false };
    };

    try {
      let sawPrivate = false;
      for (const candidateUrl of candidateUrls) {
        const result = await fetchWithVerifiedRedirects(candidateUrl);
        if (result.privateAccess) {
          sawPrivate = true;
          continue;
        }
        if (result.buffer.length > 0 && !result.isHtml) {
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('X-Drive-Filename', encodeURIComponent(result.filename));
          res.send(result.buffer);
          return;
        }
      }

      res.status(sawPrivate ? 403 : 422).json({
        error: sawPrivate
          ? 'El archivo en Google Drive es privado. Compártelo como "Cualquier persona con el enlace" (Lector) e intenta nuevamente.'
          : 'No se pudo descargar el archivo desde ese enlace de Google Drive. Verifica que el enlace sea público ("Cualquier persona con el enlace") y corresponda a un libro Excel, Google Sheets o CSV.',
      });
    } catch (error: unknown) {
      if (error instanceof Error && error.message === 'FILE_TOO_LARGE') {
        res.status(413).json({ error: 'El archivo de Google Drive supera el límite máximo de 10 MB.' });
        return;
      }
      res.status(502).json({
        error: 'No se pudo conectar con Google Drive en este momento. Intenta de nuevo.',
      });
    }
  });

  // ADMIN: List all Paz y Salvo entries
  app.get('/api/admin/paz-y-salvos', requireAdmin, async (_req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await listAllPazYSalvos();
      res.json({ items: rows.map(serializePazYSalvo) });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los registros de Paz y Salvo.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Create Paz y Salvo entry
  app.post('/api/admin/paz-y-salvos', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const registrationNumber =
      typeof req.body?.registrationNumber === 'string'
        ? req.body.registrationNumber.trim().slice(0, 60)
        : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 140) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
    const rawUrl = typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl : '';
    const validUrl = validateHttpsUrl(rawUrl);

    if (!registrationNumber) {
      res.status(400).json({ error: 'Ingresa el número de registro del Paz y Salvo.' });
      return;
    }
    if (!name) {
      res.status(400).json({ error: 'Ingresa el nombre del Paz y Salvo.' });
      return;
    }
    if (!validUrl) {
      res.status(400).json({ error: 'Ingresa un link de descarga válido que inicie con https://' });
      return;
    }

    try {
      const actor = formatActorLabel(req);
      const created = await createPazYSalvo({
        registrationNumber,
        name,
        description,
        downloadUrl: validUrl,
        isPublished: true,
        createdBy: actor,
      });

      await recordAuditLog({
        action: 'CREAR',
        module: 'PAZ_Y_SALVO',
        targetKey: created.registrationNumber,
        actor,
        summary: `Registró el Paz y Salvo "${created.name}"`,
        details: `Registro N.º ${created.registrationNumber} · Link: ${created.downloadUrl}`,
        ...extractAuditContext(req),
      });

      res.status(201).json({ item: serializePazYSalvo(created) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo registrar el Paz y Salvo.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Bulk import Paz y Salvo entries from template rows
  app.post(
    '/api/admin/paz-y-salvos/bulk',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
      if (!rows || rows.length === 0) {
        res.status(400).json({ error: 'El archivo no contiene filas válidas para cargar.' });
        return;
      }
      if (rows.length > MAX_BULK_ROWS) {
        res.status(400).json({
          error: `Solo se permiten hasta ${MAX_BULK_ROWS} registros por archivo.`,
        });
        return;
      }

      const actor = formatActorLabel(req);
      const auditCtx = extractAuditContext(req);
      let createdCount = 0;
      const errors: string[] = [];

      try {
        for (let i = 0; i < rows.length; i += 1) {
          const raw = rows[i] as Record<string, unknown>;
          const rowNum = i + 2;
          const registrationNumber = String(raw?.registrationNumber ?? '')
            .trim()
            .slice(0, 60);
          const name = String(raw?.name ?? '')
            .trim()
            .slice(0, 140);
          const description = String(raw?.description ?? '')
            .trim()
            .slice(0, 500);
          const validUrl = validateHttpsUrl(String(raw?.downloadUrl ?? ''));

          if (!registrationNumber) {
            errors.push(`Fila ${rowNum}: falta el número de registro.`);
            continue;
          }
          if (!name) {
            errors.push(`Fila ${rowNum} (${registrationNumber}): falta el nombre.`);
            continue;
          }
          if (!validUrl) {
            errors.push(
              `Fila ${rowNum} (${registrationNumber}): link de descarga inválido (debe iniciar con https://).`
            );
            continue;
          }

          await createPazYSalvo({
            registrationNumber,
            name,
            description,
            downloadUrl: validUrl,
            isPublished: true,
            createdBy: actor,
          });
          createdCount += 1;
        }

        if (createdCount > 0) {
          await recordAuditLog({
            action: 'CARGA_MASIVA',
            module: 'PAZ_Y_SALVO',
            targetKey: `${createdCount} registro(s)`,
            actor,
            summary: `Cargó masivamente ${createdCount} registro(s) de Paz y Salvo`,
            details: `Agregados: ${createdCount} · Omitidos: ${errors.length}`,
            ...auditCtx,
          });
        }

        const allItems = await listAllPazYSalvos();
        res.json({
          createdCount,
          skippedCount: errors.length,
          errors: errors.slice(0, 10),
          items: allItems.map(serializePazYSalvo),
        });
      } catch (error: unknown) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo completar la carga masiva de Paz y Salvo.';
        res.status(500).json({ error: message });
      }
    }
  );

  // ADMIN: Update Paz y Salvo entry
  app.put('/api/admin/paz-y-salvos/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const numericId = Number.parseInt(String(req.params.id ?? ''), 10);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      res.status(400).json({ error: 'Identificador inválido.' });
      return;
    }

    const registrationNumber =
      typeof req.body?.registrationNumber === 'string'
        ? req.body.registrationNumber.trim().slice(0, 60)
        : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 140) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
    const rawUrl = typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl : '';
    const validUrl = validateHttpsUrl(rawUrl);

    if (!registrationNumber || !name || !validUrl) {
      res.status(400).json({
        error: 'Verifica el número de registro, el nombre y el enlace seguro (https://).',
      });
      return;
    }

    try {
      const actor = formatActorLabel(req);
      const previous = await getPazYSalvoById(numericId);
      if (!previous) {
        res.status(404).json({ error: 'Registro de Paz y Salvo no encontrado.' });
        return;
      }

      const updated = await updatePazYSalvo(numericId, {
        registrationNumber,
        name,
        description,
        downloadUrl: validUrl,
        isPublished: true,
      });
      if (!updated) {
        res.status(404).json({ error: 'Registro de Paz y Salvo no encontrado.' });
        return;
      }

      const changes: string[] = [];
      if (previous.registrationNumber !== updated.registrationNumber) {
        changes.push(`Registro: ${previous.registrationNumber} → ${updated.registrationNumber}`);
      }
      if (previous.name !== updated.name) {
        changes.push(`Nombre: ${previous.name} → ${updated.name}`);
      }
      if (previous.description !== updated.description) {
        changes.push('Descripción actualizada');
      }
      if (previous.downloadUrl !== updated.downloadUrl) {
        changes.push('Enlace de descarga actualizado');
      }

      await recordAuditLog({
        action: 'EDITAR',
        module: 'PAZ_Y_SALVO',
        targetKey: updated.registrationNumber,
        actor,
        summary: `Editó el Paz y Salvo "${updated.name}"`,
        details: changes.length > 0 ? changes.join(' · ') : 'Guardó cambios sin modificaciones',
        ...extractAuditContext(req),
      });

      res.json({ item: serializePazYSalvo(updated) });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo actualizar el Paz y Salvo.';
      res.status(500).json({ error: message });
    }
  });

  // ADMIN: Delete Paz y Salvo entry
  app.delete(
    '/api/admin/paz-y-salvos/:id',
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const numericId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isInteger(numericId) || numericId <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      try {
        const actor = formatActorLabel(req);
        const deleted = await deletePazYSalvoById(numericId);
        if (deleted) {
          await recordAuditLog({
            action: 'ELIMINAR',
            module: 'PAZ_Y_SALVO',
            targetKey: deleted.registrationNumber,
            actor,
            summary: `Eliminó el Paz y Salvo "${deleted.name}"`,
            details: `Registro N.º ${deleted.registrationNumber}`,
            ...extractAuditContext(req),
          });
        }
        res.json({ ok: true });
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'No se pudo eliminar el Paz y Salvo.';
        res.status(500).json({ error: message });
      }
    }
  );

  // RESEND EMAIL NOTIFICATIONS: Non-secret status & rate-limited site activity summary endpoint
  const ALLOWED_ACTIVITY_TYPES = new Set<ActivityEventType>([
    'pago',
    'donacion',
    'conversacion',
    'pqrs',
    'empresa',
    'curso',
    'encuesta',
    'paz_y_salvo',
    'actividad',
  ]);
  const activityNotifyAttempts = new Map<string, { count: number; resetAt: number }>();
  const MAX_ACTIVITY_NOTIFY_ATTEMPTS = 25;
  const ACTIVITY_NOTIFY_WINDOW_MS = 10 * 60 * 1000;

  app.get('/api/notifications/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ configured: isResendConfigured() });
  });

  app.get(
    '/api/admin/notifications/diagnostics',
    requireAdmin,
    async (_req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const diag = await getResendDiagnostics();
      res.json(diag);
    }
  );

  app.post(
    '/api/admin/notifications/test',
    requireAdmin,
    async (_req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await sendActivitySummaryEmail({
        eventType: 'actividad',
        title: `Prueba de conexión Resend (${new Date().toISOString().slice(11, 19)})`,
        summary: 'Verificación directa de entrega desde el servidor de la Fundación ULEP.',
        details: [{ label: 'Origen', value: 'Prueba administrativa de Resend' }],
        pagePath: '/',
      });
      res.status(result.sent ? 200 : 502).json(result);
    }
  );

  app.post('/api/notifications/activity', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = extractClientIp(req);
    const now = Date.now();
    if (activityNotifyAttempts.size > 500) {
      for (const [ipKey, entry] of activityNotifyAttempts.entries()) {
        if (entry.resetAt <= now) activityNotifyAttempts.delete(ipKey);
      }
    }
    const bucket = activityNotifyAttempts.get(clientIp);
    if (!bucket || bucket.resetAt <= now) {
      activityNotifyAttempts.set(clientIp, {
        count: 1,
        resetAt: now + ACTIVITY_NOTIFY_WINDOW_MS,
      });
    } else if (bucket.count >= MAX_ACTIVITY_NOTIFY_ATTEMPTS) {
      res.status(429).json({ error: 'Límite temporal de notificaciones alcanzado.' });
      return;
    } else {
      bucket.count += 1;
    }

    const rawType = typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : '';
    const eventType: ActivityEventType = ALLOWED_ACTIVITY_TYPES.has(rawType as ActivityEventType)
      ? (rawType as ActivityEventType)
      : 'actividad';

    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
    const summary =
      typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 800) : '';
    if (!title || !summary) {
      res.status(400).json({ error: 'Se requiere título y resumen de la actividad.' });
      return;
    }

    const rawDetails: unknown[] = Array.isArray(req.body?.details) ? req.body.details : [];
    const details = rawDetails
      .slice(0, 12)
      .filter(
        (item: unknown): item is { label: string; value: string } =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as { label?: unknown }).label === 'string' &&
              typeof (item as { value?: unknown }).value === 'string'
          )
      )
      .map((item: { label: string; value: string }) => ({
        label: item.label.trim().slice(0, 60),
        value: item.value.trim().slice(0, 500),
      }))
      .filter((item: { label: string; value: string }) => item.label && item.value);

    const pagePath =
      typeof req.body?.pagePath === 'string' ? req.body.pagePath.trim().slice(0, 160) : '';
    const replyTo =
      typeof req.body?.replyTo === 'string' ? req.body.replyTo.trim().slice(0, 160) : undefined;

    const result = await sendActivitySummaryEmail({
      eventType,
      title,
      summary,
      details,
      pagePath,
      replyTo,
    });

    res.status(202).json({
      ok: true,
      sent: result.sent,
      skipped: Boolean(result.skipped),
    });
  });

  // Modo Empresa live chat, line/WhatsApp toggle, conversation flow builder & RBAC API
  app.use(createEmpresaChatRouter());

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Ruta de API no encontrada.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

void startServer();
