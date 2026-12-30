// Supabase Edge Function: Signed Bold Botón de Pagos Checkout Config
// Deploy:
//   supabase secrets set BOLD_API_KEY="TU_LLAVE_DE_IDENTIDAD" BOLD_SECRET_KEY="TU_LLAVE_SECRETA"
//   supabase functions deploy bold-checkout-config --no-verify-jwt
//
// Works seamlessly for static GitHub Pages deployments (https://fundacionulep.fun)
// as well as full-stack deployments, keeping BOLD_SECRET_KEY strictly server-side.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendResendActivityEmail } from '../_shared/resend.ts';

function createServiceSupabaseClient(supabaseUrl: string, serviceRoleKey: string) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const INVOICE_ID_REGEX = /^[A-Za-z0-9._:-]{1,120}$/;
const BOLD_TX_ID_REGEX = /^[A-Za-z0-9_-]{4,120}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOLD_LINK_API_URL = 'https://integrations.api.bold.co/online/link/v1';
const BOLD_PAYMENT_METHODS_URL = 'https://integrations.api.bold.co/online/link/v1/payment_methods';
const BOLD_PAYMENT_VOUCHER_URL = 'https://payments.api.bold.co/v2/payment-voucher';
const BOLD_ONLINE_API_URL = 'https://api.online.payments.bold.co';

type BoldScope = 'link_and_online' | 'boton_only' | 'online_api_only' | 'unconfigured';

interface BoldButtonScopeProbe {
  scope: BoldScope;
  buttonReady: boolean;
  warning: string;
  status: number;
}

let cachedBoldScopeProbe: {
  key: string;
  expiresAt: number;
  value: BoldButtonScopeProbe;
} | null = null;

async function probeBoldButtonScope(boldApiKey: string): Promise<BoldButtonScopeProbe> {
  if (!boldApiKey || /^https?:\/\//i.test(boldApiKey)) {
    return {
      scope: 'unconfigured',
      buttonReady: false,
      warning: 'Falta configurar BOLD_API_KEY con la Llave de identidad de Botón de pagos.',
      status: 0,
    };
  }

  if (
    cachedBoldScopeProbe &&
    cachedBoldScopeProbe.key === boldApiKey &&
    Date.now() < cachedBoldScopeProbe.expiresAt
  ) {
    return cachedBoldScopeProbe.value;
  }

  let result: BoldButtonScopeProbe = {
    scope: 'boton_only',
    buttonReady: true,
    warning: '',
    status: 0,
  };

  try {
    const linkRes = await fetch(BOLD_PAYMENT_METHODS_URL, {
      method: 'GET',
      headers: {
        Authorization: `x-api-key ${boldApiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (linkRes.ok) {
      result = {
        scope: 'link_and_online',
        buttonReady: true,
        warning: '',
        status: linkRes.status,
      };
    } else if (linkRes.status === 403 || linkRes.status === 401) {
      let voucherStatus = 0;
      try {
        const voucherRes = await fetch(`${BOLD_PAYMENT_VOUCHER_URL}/ULEP-PROBE-0`, {
          method: 'GET',
          headers: {
            Authorization: `x-api-key ${boldApiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4000),
        });
        voucherStatus = voucherRes.status;
      } catch {
        // Ignore transient voucher probe error
      }

      if (voucherStatus !== 0 && voucherStatus !== 401 && voucherStatus !== 403) {
        result = {
          scope: 'boton_only',
          buttonReady: true,
          warning: '',
          status: voucherStatus,
        };
      } else {
        let onlineStatus = 0;
        try {
          const onlineRes = await fetch(`${BOLD_ONLINE_API_URL}/v1/payment-intent/ULEP-PROBE-0`, {
            method: 'GET',
            headers: {
              Authorization: `x-api-key ${boldApiKey}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(4000),
          });
          onlineStatus = onlineRes.status;
        } catch {
          // Ignore transient online API probe error
        }

        if (
          onlineStatus !== 0 &&
          onlineStatus !== 401 &&
          onlineStatus !== 403 &&
          (voucherStatus === 401 || voucherStatus === 403)
        ) {
          result = {
            scope: 'online_api_only',
            buttonReady: false,
            warning:
              'La llave configurada en BOLD_API_KEY pertenece a "API de Pagos en Línea" y Bold la rechaza (HTTP 403) en el Botón de Pagos. Reemplaza BOLD_API_KEY y BOLD_SECRET_KEY por las llaves de "Botón de pagos" desde tu panel de Bold.',
            status: voucherStatus,
          };
        } else {
          result = {
            scope: 'boton_only',
            buttonReady: true,
            warning: '',
            status: voucherStatus || linkRes.status,
          };
        }
      }
    }
  } catch {
    result = {
      scope: 'boton_only',
      buttonReady: true,
      warning: '',
      status: 0,
    };
  }

  cachedBoldScopeProbe = {
    key: boldApiKey,
    expiresAt: Date.now() + (result.buttonReady ? 10 * 60 * 1000 : 30 * 1000),
    value: result,
  };
  return result;
}

function resolveAllowedOrigin(req: Request): string {
  const origin = (req.headers.get('origin') ?? '').trim().replace(/\/+$/, '');
  if (!origin) return 'https://fundacionulep.fun';
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      host === 'fundacionulep.fun' ||
      host === 'www.fundacionulep.fun' ||
      host.endsWith('.github.io') ||
      host.endsWith('.run.app') ||
      ((host === 'localhost' || host === '127.0.0.1') && parsed.protocol === 'http:');
    if (isAllowed && (parsed.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1')) {
      return parsed.origin;
    }
  } catch {
    // ignore invalid origin
  }
  return '';
}

function buildCorsHeaders(origin: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, X-Firebase-Token',
    'Access-Control-Max-Age': '600',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const FIREBASE_PROJECT_ID = 'fluted-graph-72ts5';
const ADMIN_EMAIL = 'grupoulep@gmail.com';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedFirebaseJwks: { keys: JsonWebKey[]; expiresAt: number } | null = null;

function decodeBase64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function decodeBase64UrlJson<T>(input: string): T | null {
  try {
    const bytes = decodeBase64UrlToUint8Array(input);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function getFirebasePublicJwks(): Promise<JsonWebKey[]> {
  if (cachedFirebaseJwks && Date.now() < cachedFirebaseJwks.expiresAt) {
    return cachedFirebaseJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    throw new Error('No se pudieron descargar las llaves públicas de Firebase.');
  }
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 300_000;
  const json = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedFirebaseJwks = { keys, expiresAt: Date.now() + ttlMs };
  return keys;
}

async function verifyFirebaseAdminIdToken(idToken: string): Promise<boolean> {
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);
  if (!header || !payload || header.alg !== 'RS256' || !header.kid) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    typeof payload.sub !== 'string' ||
    !payload.sub
  ) {
    return false;
  }

  const email = String(payload.email ?? '').trim().toLowerCase();
  if (email !== ADMIN_EMAIL || payload.email_verified !== true) {
    return false;
  }

  const keys = await getFirebasePublicJwks();
  const matchingKey = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!matchingKey) return false;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchingKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signatureBytes = decodeBase64UrlToUint8Array(sigB64);
  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signatureBytes, signedData);
}

async function isAuthorizedHybridAdmin(
  req: Request,
  supabaseUrl: string,
  serviceRoleKey: string,
  anonKey: string
): Promise<boolean> {
  const firebaseToken = (req.headers.get('x-firebase-token') ?? '').trim();
  if (firebaseToken) {
    try {
      if (await verifyFirebaseAdminIdToken(firebaseToken)) {
        return true;
      }
    } catch {
      // Fall through to check Supabase token if provided
    }
  }

  const authHeader = (req.headers.get('authorization') ?? '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const bearerToken = bearerMatch?.[1]?.trim() ?? '';
  if (
    bearerToken &&
    bearerToken !== anonKey &&
    bearerToken !== serviceRoleKey &&
    supabaseUrl &&
    serviceRoleKey
  ) {
    try {
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data, error } = await adminClient.auth.getUser(bearerToken);
      const email = String(data?.user?.email ?? '').trim().toLowerCase();
      if (!error && email === ADMIN_EMAIL) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function mapBoldPaymentLedgerRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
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
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

function normalizeSecret(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val.replace(/^(?:Authorization\s*:\s*)?(?:x-api-key|bearer)\s+/i, '').trim();
}

function parseCopAmount(rawAmount: string): number {
  const trimmed = rawAmount.trim();
  if (!trimmed) return 0;
  const withoutTrailingDecimals = trimmed.replace(/[.,]\d{2}(?=\s*(?:cop)?$)/i, '');
  const digitsOnly = withoutTrailingDecimals.replace(/\D/g, '');
  if (!digitsOnly) return 0;
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return 0;
  return parsed;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteCount: number): string {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function normalizeBoldRemoteStatus(
  raw: unknown
): 'APPROVED' | 'REJECTED' | 'PENDING' | 'VOIDED' | 'EXPIRED' {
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
  if (val === 'REJECTED' || val === 'FAILED' || val === 'SALE_REJECTED' || val === 'DECLINED') {
    return 'REJECTED';
  }
  if (val === 'VOIDED' || val === 'CANCELLED' || val === 'CANCELED' || val === 'VOID_APPROVED') {
    return 'VOIDED';
  }
  if (val === 'EXPIRED') return 'EXPIRED';
  return 'PENDING';
}

async function queryBoldRemoteTransaction(
  orderId: string,
  boldApiKey: string
): Promise<Record<string, unknown> | null> {
  const urls = orderId.startsWith('LNK_')
    ? [`${BOLD_LINK_API_URL}/${encodeURIComponent(orderId)}`]
    : [
        `${BOLD_PAYMENT_VOUCHER_URL}/${encodeURIComponent(orderId)}`,
        `${BOLD_ONLINE_API_URL}/v1/payment-intent/${encodeURIComponent(orderId)}`,
      ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `x-api-key ${boldApiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (json && typeof json === 'object') {
        return json;
      }
    } catch {
      // Try next Bold endpoint
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const allowedOrigin = resolveAllowedOrigin(req);
  const headers = buildCorsHeaders(allowedOrigin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: { ...headers, Allow: 'POST, OPTIONS' },
    });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JSON');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud JSON inválida.' }), {
      status: 400,
      headers,
    });
  }

  const rawSupabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  let supabaseUrl = '';
  if (rawSupabaseUrl) {
    try {
      const parsed = new URL(rawSupabaseUrl);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        supabaseUrl = parsed.origin;
      }
    } catch {
      supabaseUrl = '';
    }
  }
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey).trim();

  if (body.mode === 'panel_login') {
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password.trim() : '';
    const expectedUser = (
      Deno.env.get('ADMIN_USERNAME') ??
      Deno.env.get('DEFAULT_PANEL_USER') ??
      '902050377'
    ).trim();
    const expectedPass = (
      Deno.env.get('ADMIN_PASSWORD') ??
      Deno.env.get('DEFAULT_PANEL_PASS') ??
      '902050377'
    ).trim();
    const adminEmail = 'grupoulep@gmail.com';

    if (!username || !password) {
      return new Response(JSON.stringify({ error: 'Ingresa tu usuario y contraseña.' }), {
        status: 400,
        headers,
      });
    }

    const userDigest = await sha256Hex(username);
    const expectedUserDigest = await sha256Hex(expectedUser);
    const emailUserDigest = await sha256Hex(username.toLowerCase());
    const adminEmailDigest = await sha256Hex(adminEmail);
    const passDigest = await sha256Hex(password);
    const expectedPassDigest = await sha256Hex(expectedPass);

    const userMatches =
      timingSafeEqualStr(userDigest, expectedUserDigest) ||
      timingSafeEqualStr(emailUserDigest, adminEmailDigest);
    const passMatches = timingSafeEqualStr(passDigest, expectedPassDigest);

    if (!userMatches || !passMatches) {
      return new Response(JSON.stringify({ error: 'Usuario o contraseña incorrectos.' }), {
        status: 401,
        headers,
      });
    }

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Supabase Auth no está disponible en esta función.' }),
        { status: 503, headers }
      );
    }

    try {
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const { data: usersList } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      const existingAdmin = usersList?.users?.find(
        (u) => (u.email || '').trim().toLowerCase() === adminEmail
      );

      if (existingAdmin) {
        await adminClient.auth.admin.updateUserById(existingAdmin.id, {
          password: expectedPass,
          email_confirm: true,
        });
      } else {
        await adminClient.auth.admin.createUser({
          email: adminEmail,
          password: expectedPass,
          email_confirm: true,
          user_metadata: { role: 'admin', panel_user: expectedUser },
        });
      }

      const authClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
        email: adminEmail,
        password: expectedPass,
      });

      if (signInErr || !signInData.session) {
        return new Response(
          JSON.stringify({
            error: signInErr?.message || 'No se pudo iniciar la sesión en Supabase Auth.',
          }),
          { status: 500, headers }
        );
      }

      return new Response(
        JSON.stringify({
          ok: true,
          access_token: signInData.session.access_token,
          refresh_token: signInData.session.refresh_token,
          user: signInData.user,
        }),
        { status: 200, headers }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Error al iniciar sesión en Supabase Auth.',
        }),
        { status: 500, headers }
      );
    }
  }

  const boldApiKey = normalizeSecret(
    Deno.env.get('BOLD_API_KEY') ??
      Deno.env.get('BOLD_IDENTITY_KEY') ??
      Deno.env.get('BOLD_PUBLIC_API_KEY')
  );
  const boldSecretKey = normalizeSecret(
    Deno.env.get('BOLD_SECRET_KEY') ?? Deno.env.get('BOLD_INTEGRITY_KEY')
  );

  if (
    body.mode === 'admin_list_bold' ||
    body.mode === 'admin_sync_bold' ||
    body.mode === 'admin_delete_bold' ||
    body.mode === 'admin_verify_history_delete'
  ) {
    const authorized = await isAuthorizedHybridAdmin(req, supabaseUrl, serviceRoleKey, anonKey);
    if (!authorized) {
      return new Response(
        JSON.stringify({
          error: 'Debes conectar la cuenta Google administradora autorizada para esta acción.',
        }),
        { status: 401, headers }
      );
    }

    if (body.mode === 'admin_delete_bold' || body.mode === 'admin_verify_history_delete') {
      const providedPassword = typeof body.password === 'string' ? body.password.trim() : '';
      const expectedDeletePassword = (
        Deno.env.get('ADMIN_HISTORY_DELETE_PASSWORD') ??
        Deno.env.get('BOLD_DELETE_PASSWORD') ??
        Deno.env.get('DEFAULT_PANEL_PASS') ??
        '902050377'
      ).trim();

      if (!providedPassword) {
        return new Response(
          JSON.stringify({ error: 'Ingresa la contraseña de confirmación.' }),
          { status: 400, headers }
        );
      }

      const providedDigest = await sha256Hex(providedPassword);
      const expectedDigest = await sha256Hex(expectedDeletePassword);
      if (!timingSafeEqualStr(providedDigest, expectedDigest)) {
        return new Response(
          JSON.stringify({ error: 'Contraseña incorrecta. No se eliminó ningún registro.' }),
          { status: 403, headers }
        );
      }

      if (body.mode === 'admin_verify_history_delete') {
        let deletedSupabaseCount = 0;
        if (supabaseUrl && serviceRoleKey) {
          const supabase = createServiceSupabaseClient(supabaseUrl, serviceRoleKey);
          const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
          const uuidIds = rawIds
            .map((v) => String(v ?? '').trim())
            .filter((v) => UUID_REGEX.test(v))
            .slice(0, 500);
          const deleteAll = rawIds.length === 0 || body.all === true;

          if (deleteAll) {
            const { data: deletedRows } = await supabase
              .from('audit_logs')
              .delete()
              .not('id', 'is', null)
              .select('id');
            if (Array.isArray(deletedRows)) deletedSupabaseCount = deletedRows.length;
          } else if (uuidIds.length > 0) {
            const { data: deletedRows } = await supabase
              .from('audit_logs')
              .delete()
              .in('id', uuidIds)
              .select('id');
            if (Array.isArray(deletedRows)) deletedSupabaseCount = deletedRows.length;
          }
        }
        return new Response(
          JSON.stringify({ ok: true, deletedCount: deletedSupabaseCount }),
          { status: 200, headers }
        );
      }

      // admin_delete_bold
      if (!supabaseUrl || !serviceRoleKey) {
        return new Response(
          JSON.stringify({ error: 'La base de datos de pasarela Bold en Supabase no está configurada.' }),
          { status: 503, headers }
        );
      }
      const rawIds: unknown[] = Array.isArray(body.ids)
        ? body.ids
        : body.id !== undefined
        ? [body.id]
        : [];
      const safeIds = Array.from(
        new Set(
          rawIds
            .map((v) => Number.parseInt(String(v), 10))
            .filter((n) => Number.isInteger(n) && n > 0)
        )
      ).slice(0, 300);

      if (safeIds.length === 0) {
        return new Response(
          JSON.stringify({ error: 'Selecciona al menos un registro válido de Pagos Bold.' }),
          { status: 400, headers }
        );
      }

      const supabase = createServiceSupabaseClient(supabaseUrl, serviceRoleKey);
      const { data: deletedRows, error: delErr } = await supabase
        .from('bold_payments')
        .delete()
        .in('id', safeIds)
        .select('id');

      if (delErr) {
        return new Response(
          JSON.stringify({ error: 'No se pudieron eliminar los registros de Pagos Bold.' }),
          { status: 500, headers }
        );
      }

      const deletedIds = Array.isArray(deletedRows)
        ? deletedRows
            .map((r) => Number((r as { id?: unknown }).id))
            .filter((n) => Number.isInteger(n) && n > 0)
        : safeIds;

      return new Response(JSON.stringify({ ok: true, deletedIds }), { status: 200, headers });
    }

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'La base de datos de pasarela Bold en Supabase no está configurada.' }),
        { status: 503, headers }
      );
    }

    const supabase = createServiceSupabaseClient(supabaseUrl, serviceRoleKey);

    if (body.mode === 'admin_list_bold') {
      const { data: rows, error: listErr } = await supabase
        .from('bold_payments')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(300);

      if (listErr) {
        console.error('[bold-checkout-config] admin_list_bold query error:', {
          code: listErr.code,
          message: listErr.message,
          details: listErr.details,
          hint: listErr.hint,
        });
        return new Response(
          JSON.stringify({
            error: 'No se pudieron consultar los pagos Bold desde Supabase.',
            dbErrorCode: listErr.code || '',
            dbErrorMessage: listErr.message || '',
          }),
          { status: 500, headers }
        );
      }

      const rawWebhookSecret = normalizeSecret(Deno.env.get('BOLD_WEBHOOK_SECRET'));
      const webhookLooksLikeUrl = /^https?:\/\//i.test(rawWebhookSecret);
      const webhookSecret = webhookLooksLikeUrl ? '' : rawWebhookSecret;
      const sandboxMode =
        (Deno.env.get('BOLD_SANDBOX_MODE') ?? Deno.env.get('BOLD_SANDBOX') ?? '')
          .trim()
          .toLowerCase() === 'true';
      const hasButtonPair = Boolean(boldApiKey && boldSecretKey && boldApiKey !== boldSecretKey);
      const scopeProbe = hasButtonPair
        ? await probeBoldButtonScope(boldApiKey)
        : {
            scope: 'unconfigured' as BoldScope,
            buttonReady: false,
            warning:
              boldApiKey && boldSecretKey && boldApiKey === boldSecretKey
                ? 'BOLD_API_KEY y BOLD_SECRET_KEY tienen la misma llave pegada. Reemplaza BOLD_API_KEY por tu Llave de identidad.'
                : '',
            status: 0,
          };

      return new Response(
        JSON.stringify({
          items: Array.isArray(rows)
            ? rows.map((row) => mapBoldPaymentLedgerRow(row as Record<string, unknown>))
            : [],
          config: {
            apiKeyConfigured: hasButtonPair,
            webhookSecretConfigured: Boolean(webhookSecret || boldSecretKey || sandboxMode),
            sandboxMode,
            webhookUrl: `${supabaseUrl}/functions/v1/bold-webhook`,
            buttonReady: hasButtonPair && scopeProbe.buttonReady,
            apiScope: hasButtonPair ? scopeProbe.scope : 'unconfigured',
            webhookLooksLikeUrl,
            keyWarning: scopeProbe.warning || undefined,
          },
        }),
        { status: 200, headers }
      );
    }

    const rawId = Number(body.id);
    if (!Number.isSafeInteger(rawId) || rawId <= 0) {
      return new Response(JSON.stringify({ error: 'Identificador de transacción Bold inválido.' }), {
        status: 400,
        headers,
      });
    }

    const { data: updatedRow, error: syncErr } = await supabase
      .from('bold_payments')
      .update({ firestore_synced: true })
      .eq('id', rawId)
      .select('*')
      .single();

    if (syncErr || !updatedRow) {
      return new Response(
        JSON.stringify({ error: 'No se pudo marcar como sincronizado el pago Bold.' }),
        { status: 404, headers }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        item: mapBoldPaymentLedgerRow(updatedRow as Record<string, unknown>),
      }),
      { status: 200, headers }
    );
  }

  if (!boldApiKey || !boldSecretKey) {
    return new Response(
      JSON.stringify({
        code: 'BOLD_NOT_CONFIGURED',
        error:
          'El botón de pagos Bold aún no está activado en este servidor. Configura BOLD_API_KEY y BOLD_SECRET_KEY en las variables de entorno.',
      }),
      { status: 503, headers }
    );
  }

  const mode =
    body.mode === 'donation' ? 'donation' : body.mode === 'verify' ? 'verify' : 'invoice';

  if (mode === 'verify') {
    const orderId = String(body.orderId ?? body.transactionId ?? '').trim();
    if (!BOLD_TX_ID_REGEX.test(orderId)) {
      return new Response(
        JSON.stringify({ error: 'Identificador de transacción Bold inválido.' }),
        { status: 400, headers }
      );
    }

    const quotePostgrestFilterVal = (raw: string): string =>
      `"${raw.replace(/[\r\n\0]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    const supabase =
      supabaseUrl && serviceRoleKey
        ? createServiceSupabaseClient(supabaseUrl, serviceRoleKey)
        : null;
    let existingRow: Record<string, unknown> | null = null;
    if (supabase) {
      const qOrder = quotePostgrestFilterVal(orderId);
      const { data: rows } = await supabase
        .from('bold_payments')
        .select('*')
        .or(`payment_link_id.eq.${qOrder},bold_payment_id.eq.${qOrder}`)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (rows?.[0]) existingRow = rows[0] as Record<string, unknown>;
    }

    const remote = await queryBoldRemoteTransaction(orderId, boldApiKey);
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
      const rawAmt = Number(
        payload.total ??
          totalObj?.total_amount ??
          totalObj?.total ??
          payload.amount ??
          existingRow?.amount_cop ??
          0
      );
      const safeAmountCop = Number.isFinite(rawAmt) ? Math.max(0, Math.round(rawAmt)) : 0;
      const currency = String(payload.currency ?? totalObj?.currency ?? 'COP');
      const paymentMethod = String(
        payload.payment_method ?? existingRow?.payment_method ?? ''
      ).trim();
      const transactionDate = String(
        payload.transaction_date ??
          payload.creation_date ??
          existingRow?.transaction_date ??
          new Date().toISOString()
      ).trim();
      const remotePaymentId = String(
        payload.payment_id ?? payload.transaction_id ?? existingRow?.bold_payment_id ?? ''
      ).trim();

      let knownInvoiceId = String(existingRow?.invoice_id ?? '');
      let knownCedula = String(existingRow?.cedula ?? '');
      let knownRef = String(existingRow?.reference ?? orderId);

      const ulepMatch = /^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$/i.exec(orderId);
      if (ulepMatch) {
        if (!knownCedula) knownCedula = ulepMatch[1];
        if (!existingRow?.reference) knownRef = ulepMatch[2];
      }

      const isDonation =
        knownCedula.toUpperCase() === 'DONACION' ||
        knownInvoiceId.toUpperCase() === 'DONACION' ||
        /^DON-ULEP-/i.test(orderId);

      if (supabase && normalizedStatus !== 'PENDING') {
        const persistedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' =
          normalizedStatus === 'APPROVED'
            ? 'APPROVED'
            : normalizedStatus === 'VOIDED'
            ? 'VOIDED'
            : normalizedStatus === 'EXPIRED'
            ? 'EXPIRED'
            : 'REJECTED';
        const apiEventType =
          normalizedStatus === 'APPROVED'
            ? 'API_VERIFIED_APPROVED'
            : normalizedStatus === 'VOIDED'
            ? 'API_VERIFIED_VOIDED'
            : normalizedStatus === 'EXPIRED'
            ? 'API_VERIFIED_EXPIRED'
            : 'API_VERIFIED_REJECTED';

        let invoiceSynced = Boolean(existingRow?.firestore_synced);
        if (persistedStatus === 'APPROVED' && !isDonation) {
          if (UUID_REGEX.test(knownInvoiceId)) {
            const { error: patchErr } = await supabase
              .from('payments')
              .update({ is_paid: true, updated_by: 'bold-api-verify' })
              .eq('id', knownInvoiceId);
            if (!patchErr) invoiceSynced = true;
          } else if (knownCedula && /^[0-9]{5,15}$/.test(knownCedula)) {
            const normalizeRefSlug = (raw: string) =>
              raw.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
            const { data: cedulaRows } = await supabase
              .from('payments')
              .select('id, cedula, reference, is_paid')
              .eq('cedula', knownCedula)
              .order('updated_at', { ascending: false })
              .limit(50);
            const list = (cedulaRows ?? []) as {
              id: string;
              cedula: string;
              reference: string;
              is_paid: boolean;
            }[];
            const targetLower = knownRef.trim().toLowerCase();
            const targetSlug = normalizeRefSlug(knownRef);
            const matched =
              list.find((r) => r.reference.trim().toLowerCase() === targetLower) ||
              list.find((r) => {
                const rSlug = normalizeRefSlug(r.reference);
                if (!targetSlug || !rSlug) return false;
                if (rSlug === targetSlug) return true;
                return targetSlug.length >= 16 && rSlug.startsWith(targetSlug);
              });
            if (matched) {
              knownInvoiceId = String(matched.id);
              knownRef = String(matched.reference);
              if (matched.is_paid) {
                invoiceSynced = true;
              } else {
                const { error: patchErr } = await supabase
                  .from('payments')
                  .update({ is_paid: true, updated_by: 'bold-api-verify' })
                  .eq('id', matched.id);
                if (!patchErr) invoiceSynced = true;
              }
            }
          }
        }

        const prevStatus = String(existingRow?.status ?? '').toUpperCase();
        const isProtectedDowngrade =
          prevStatus === 'APPROVED' && persistedStatus !== 'APPROVED' && persistedStatus !== 'VOIDED';

        if (existingRow?.id) {
          if (!isProtectedDowngrade) {
            await supabase
              .from('bold_payments')
              .update({
                invoice_id: knownInvoiceId || undefined,
                cedula: knownCedula || undefined,
                reference: knownRef || undefined,
                status: persistedStatus,
                event_type: apiEventType,
                bold_payment_id: remotePaymentId || undefined,
                payment_method: paymentMethod || undefined,
                amount_cop: safeAmountCop > 0 ? String(safeAmountCop) : undefined,
                currency,
                transaction_date: transactionDate,
                firestore_synced: invoiceSynced,
              })
              .eq('id', existingRow.id);
          }
        } else {
          await supabase.from('bold_payments').insert({
            payment_link_id: orderId.slice(0, 120),
            invoice_id: knownInvoiceId,
            cedula: isDonation ? 'DONACION' : knownCedula,
            reference: knownRef || orderId,
            concept: isDonation
              ? 'Donación verificada vía API Bold'
              : 'Pago verificado vía API Bold',
            amount_display:
              safeAmountCop > 0 ? `$${safeAmountCop.toLocaleString('es-CO')}` : '',
            amount_cop: String(safeAmountCop),
            currency,
            status: persistedStatus,
            event_type: apiEventType,
            bold_payment_id: remotePaymentId,
            bold_subject: orderId,
            payment_method: paymentMethod,
            transaction_date: transactionDate,
            firestore_synced: invoiceSynced,
          });
        }

        if (!isProtectedDowngrade && prevStatus !== persistedStatus) {
          const statusLabel =
            persistedStatus === 'APPROVED'
              ? 'Aprobado'
              : persistedStatus === 'VOIDED'
              ? 'Anulado'
              : persistedStatus === 'EXPIRED'
              ? 'Expirado'
              : 'Rechazado';
          const amountText =
            safeAmountCop > 0
              ? `$${safeAmountCop.toLocaleString('es-CO')} ${currency}`
              : 'No informado';
          await sendResendActivityEmail({
            eventType: isDonation ? 'donacion' : 'pago',
            title: isDonation
              ? `Donación ${statusLabel.toLowerCase()} vía Bold (${amountText})`
              : `Pago ${statusLabel.toLowerCase()} vía Bold (${knownRef || orderId})`,
            summary: isDonation
              ? `Bold confirmó una donación (${apiEventType}) por ${amountText}.`
              : `Bold confirmó el estado ${statusLabel.toLowerCase()} para la factura ${knownRef || orderId}.`,
            details: [
              { label: 'Estado', value: `${statusLabel} (${apiEventType})` },
              { label: 'Valor', value: amountText },
              ...(knownCedula && knownCedula !== 'DONACION'
                ? [{ label: 'Cédula / Documento', value: knownCedula }]
                : []),
              { label: 'Referencia / Orden', value: knownRef || orderId },
              ...(paymentMethod ? [{ label: 'Método de pago', value: paymentMethod }] : []),
              ...(remotePaymentId ? [{ label: 'ID Transacción Bold', value: remotePaymentId }] : []),
              {
                label: 'Factura actualizada automáticamente',
                value: invoiceSynced ? 'Sí, marcada como pagada' : 'Pendiente / No aplica',
              },
            ],
            pagePath: isDonation ? '/donaciones.html' : '/tramites.html',
            dedupeKey: `bold-verify:${orderId}:${persistedStatus}`,
          });
        }
      }

      return new Response(
        JSON.stringify({
          found: true,
          source: 'bold_api',
          transactionId: orderId,
          status: normalizedStatus,
          rawStatus: String(rawStatus ?? ''),
          invoiceId: knownInvoiceId,
          cedula: knownCedula,
          reference: knownRef,
          amountCop: safeAmountCop,
          currency,
          paymentMethod,
          transactionDate,
        }),
        { status: 200, headers }
      );
    }

    if (existingRow) {
      return new Response(
        JSON.stringify({
          found: true,
          source: 'supabase',
          transactionId: orderId,
          status: normalizeBoldRemoteStatus(existingRow.status),
          rawStatus: String(existingRow.status ?? 'PENDING'),
          invoiceId: String(existingRow.invoice_id ?? ''),
          cedula: String(existingRow.cedula ?? ''),
          reference: String(existingRow.reference ?? orderId),
          amountCop: Number(existingRow.amount_cop) || 0,
          currency: String(existingRow.currency ?? 'COP'),
          paymentMethod: String(existingRow.payment_method ?? ''),
          transactionDate: String(existingRow.transaction_date ?? existingRow.updated_at ?? ''),
        }),
        { status: 200, headers }
      );
    }

    return new Response(
      JSON.stringify({
        found: false,
        transactionId: orderId,
        error: 'No se encontró una transacción Bold con ese identificador.',
      }),
      { status: 404, headers }
    );
  }

  if (boldApiKey === boldSecretKey) {
    return new Response(
      JSON.stringify({
        code: 'BOLD_INVALID_KEYS',
        error:
          'Error de configuración de Bold: BOLD_API_KEY tiene la misma Llave secreta que BOLD_SECRET_KEY. Reemplaza BOLD_API_KEY por la Llave de identidad de Bold.',
      }),
      { status: 503, headers }
    );
  }

  const scopeProbe = await probeBoldButtonScope(boldApiKey);
  if (scopeProbe.scope === 'online_api_only' && !scopeProbe.buttonReady) {
    return new Response(
      JSON.stringify({
        code: 'BOLD_WRONG_KEY_SCOPE',
        error:
          'La llave de Bold configurada pertenece a "API de Pagos en Línea" y no al "Botón de pagos". Actualiza BOLD_API_KEY y BOLD_SECRET_KEY con las llaves de Botón de pagos desde tu panel de Bold.',
      }),
      { status: 403, headers }
    );
  }

  const redirectionOrigin = allowedOrigin.startsWith('https://')
    ? allowedOrigin
    : 'https://fundacionulep.fun';
  const redirectionUrl = `${redirectionOrigin}/`;
  const originUrl = redirectionUrl;

  if (mode === 'donation') {
    const rawDonationAmount =
      typeof body.amount === 'number'
        ? String(Math.round(body.amount))
        : typeof body.amount === 'string'
        ? body.amount.trim().slice(0, 40)
        : '';
    const donorName =
      typeof body.donorName === 'string'
        ? body.donorName.replace(/[\r\n<>]/g, ' ').trim().slice(0, 60)
        : '';

    const amountCop = parseCopAmount(rawDonationAmount);
    if (amountCop > 0 && amountCop < 1000) {
      return new Response(
        JSON.stringify({
          error: 'Bold requiere un valor mínimo de $1.000 COP para donaciones en línea.',
        }),
        { status: 400, headers }
      );
    }
    if (amountCop > 50_000_000) {
      return new Response(
        JSON.stringify({
          error: 'El monto máximo por transacción en línea es de $50.000.000 COP.',
        }),
        { status: 400, headers }
      );
    }

    const orderId = `DON-ULEP-${Date.now().toString(36).toUpperCase()}-${randomHex(3)}`.slice(0, 60);
    const currency = 'COP';
    // Official Bold Botón de Pagos open-amount spec: explicit "0" + SHA-256(orderId + "0" + currency + secretKey)
    const amountStr = amountCop >= 1000 ? String(amountCop) : '0';
    const integritySignature = await sha256Hex(`${orderId}${amountStr}${currency}${boldSecretKey}`);
    const description = (
      donorName
        ? `Donación Fundación ULEP - ${donorName}`
        : 'Donación voluntaria Fundación ULEP'
    ).slice(0, 100);

    let sessionPersisted = false;
    if (supabaseUrl && serviceRoleKey) {
      try {
        const supabase = createServiceSupabaseClient(supabaseUrl, serviceRoleKey);
        const { error: insertErr } = await supabase.from('bold_payments').insert({
          payment_link_id: orderId,
          checkout_url: 'https://checkout.bold.co/library/boldPaymentButton.js',
          invoice_id: 'DONACION',
          cedula: '',
          reference: orderId,
          concept: description,
          amount_display: amountCop >= 1000 ? `$${amountCop.toLocaleString('es-CO')}` : 'Monto abierto',
          amount_cop: amountStr,
          currency,
          status: 'PENDING',
          event_type: 'SESSION_CREATED',
          firestore_synced: false,
        });
        if (insertErr) {
          console.error('[bold-checkout-config] donation insert error:', {
            code: insertErr.code,
            message: insertErr.message,
          });
        } else {
          sessionPersisted = true;
        }
      } catch (err) {
        console.error('[bold-checkout-config] donation insert exception:', err);
      }
    }

    const donationEmailRes = await sendResendActivityEmail({
      eventType: 'donacion',
      title: `Inicio de donación (${
        amountCop >= 1000 ? `$${amountCop.toLocaleString('es-CO')} COP` : 'Monto abierto'
      })`,
      summary: 'Un visitante abrió el Botón de Pagos Bold para realizar una donación voluntaria.',
      details: [
        ...(donorName ? [{ label: 'Donante', value: donorName }] : []),
        {
          label: 'Valor',
          value: amountCop >= 1000 ? `$${amountCop.toLocaleString('es-CO')} COP` : 'Monto abierto',
        },
        { label: 'Descripción', value: description },
        { label: 'Orden Bold', value: orderId },
      ],
      pagePath: '/donaciones.html',
      dedupeKey: `bold-donation:${orderId}`,
    });

    return new Response(
      JSON.stringify({
        apiKey: boldApiKey,
        orderId,
        amount: amountStr,
        currency,
        integritySignature,
        description,
        redirectionUrl,
        originUrl,
        amountCop,
        sessionPersisted,
        emailNotified: donationEmailRes.sent,
      }),
      { status: 201, headers }
    );
  }

  const rawCedula = typeof body.cedula === 'string' ? body.cedula.replace(/\D/g, '') : '';
  const reference = typeof body.reference === 'string' ? body.reference.trim().slice(0, 60) : '';
  const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId.trim() : '';
  const rawAmount = typeof body.amount === 'string' ? body.amount.trim().slice(0, 40) : '';
  const rawConcept = typeof body.concept === 'string' ? body.concept.trim().slice(0, 160) : '';

  if (!CEDULA_REGEX.test(rawCedula)) {
    return new Response(JSON.stringify({ error: 'Número de cédula inválido.' }), {
      status: 400,
      headers,
    });
  }
  if (!reference) {
    return new Response(JSON.stringify({ error: 'La factura requiere una referencia válida.' }), {
      status: 400,
      headers,
    });
  }
  if (!INVOICE_ID_REGEX.test(invoiceId)) {
    return new Response(JSON.stringify({ error: 'Identificador de factura inválido.' }), {
      status: 400,
      headers,
    });
  }

  const explicitAmountCop =
    typeof body.amountCop === 'number' && Number.isFinite(body.amountCop)
      ? Math.round(body.amountCop)
      : 0;
  const parsedAmountCop = parseCopAmount(rawAmount);
  const amountCop = explicitAmountCop >= 1000 ? explicitAmountCop : parsedAmountCop;

  if (amountCop < 1000) {
    return new Response(
      JSON.stringify({
        error:
          'Esta factura no tiene un valor válido (mínimo $1.000 COP) para enviarla a la pasarela Bold.',
      }),
      { status: 400, headers }
    );
  }

  const refSlug = reference.replace(/[^A-Za-z0-9_]/g, '').slice(0, 18) || 'FACT';
  const uniqueSuffix = `${Date.now().toString(36).slice(-5).toUpperCase()}${randomHex(2)}`;
  const orderId = `ULEP-${rawCedula}-${refSlug}-${uniqueSuffix}`.slice(0, 60);

  const currency = 'COP';
  const amountStr = String(amountCop);
  const integritySignature = await sha256Hex(`${orderId}${amountStr}${currency}${boldSecretKey}`);
  const description = (
    rawConcept ? `Factura ${reference} - ${rawConcept}` : `Factura ${reference} - Fundación ULEP`
  ).slice(0, 100);

  let sessionPersisted = false;
  if (supabaseUrl && serviceRoleKey) {
    try {
      const supabase = createServiceSupabaseClient(supabaseUrl, serviceRoleKey);
      const { error: insertErr } = await supabase.from('bold_payments').insert({
        payment_link_id: orderId,
        checkout_url: 'https://checkout.bold.co/library/boldPaymentButton.js',
        invoice_id: invoiceId,
        cedula: rawCedula,
        reference,
        concept: rawConcept || 'Pago institucional Fundación ULEP',
        amount_display: rawAmount || `$${amountCop.toLocaleString('es-CO')}`,
        amount_cop: amountStr,
        currency,
        status: 'PENDING',
        event_type: 'SESSION_CREATED',
        firestore_synced: false,
      });
      if (insertErr) {
        console.error('[bold-checkout-config] invoice insert error:', {
          code: insertErr.code,
          message: insertErr.message,
        });
      } else {
        sessionPersisted = true;
      }
    } catch (err) {
      console.error('[bold-checkout-config] invoice insert exception:', err);
    }
  }

  const invoiceEmailRes = await sendResendActivityEmail({
    eventType: 'pago',
    title: `Inicio de pago en línea (${reference})`,
    summary: `Un usuario abrió el Botón de Pagos Bold para cancelar la factura ${reference}.`,
    details: [
      { label: 'Cédula / Documento', value: rawCedula },
      { label: 'Referencia', value: reference },
      { label: 'Concepto', value: rawConcept || 'Pago institucional Fundación ULEP' },
      { label: 'Valor', value: rawAmount || `$${amountCop.toLocaleString('es-CO')} COP` },
      { label: 'Orden Bold', value: orderId },
    ],
    pagePath: '/tramites.html',
    dedupeKey: `bold-checkout:${orderId}`,
  });

  return new Response(
    JSON.stringify({
      apiKey: boldApiKey,
      orderId,
      amount: amountStr,
      currency,
      integritySignature,
      description,
      redirectionUrl,
      originUrl,
      amountCop,
      sessionPersisted,
      emailNotified: invoiceEmailRes.sent,
    }),
    { status: 201, headers }
  );
});
