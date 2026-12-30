// Supabase Edge Function: Site Activity Email Notifications via Resend
// Deploy:
//   supabase secrets set RESEND_API_KEY="re_..."
//   supabase functions deploy resend-notify --no-verify-jwt

import {
  sendResendActivityEmail,
  type ActivityEventType,
} from '../_shared/resend.ts';

const ALLOWED_TYPES = new Set<ActivityEventType>([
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

const ipBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_PER_WINDOW = 25;
const WINDOW_MS = 10 * 60 * 1000;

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
    // Ignore malformed origin
  }
  return '';
}

function buildCorsHeaders(origin: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
    'Access-Control-Max-Age': '600',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (ipBuckets.size > 500) {
    for (const [k, v] of ipBuckets.entries()) {
      if (v.resetAt <= now) ipBuckets.delete(k);
    }
  }
  const bucket = ipBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    ipBuckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (bucket.count >= MAX_PER_WINDOW) return false;
  bucket.count += 1;
  return true;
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

  const clientIp =
    (req.headers.get('x-forwarded-for') ?? req.headers.get('cf-connecting-ip') ?? 'unknown')
      .split(',')[0]
      .trim()
      .slice(0, 64) || 'unknown';

  if (!checkRateLimit(clientIp)) {
    return new Response(
      JSON.stringify({ error: 'Límite temporal de notificaciones alcanzado.' }),
      { status: 429, headers }
    );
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

  const rawType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
  const eventType: ActivityEventType = ALLOWED_TYPES.has(rawType as ActivityEventType)
    ? (rawType as ActivityEventType)
    : 'actividad';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 800) : '';

  if (!title || !summary) {
    return new Response(
      JSON.stringify({ error: 'Se requiere título y resumen de la actividad.' }),
      { status: 400, headers }
    );
  }

  const rawDetails: unknown[] = Array.isArray(body.details) ? body.details : [];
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
    .map((item) => ({
      label: item.label.trim().slice(0, 60),
      value: item.value.trim().slice(0, 500),
    }))
    .filter((item) => item.label && item.value);

  const pagePath =
    typeof body.pagePath === 'string' ? body.pagePath.trim().slice(0, 160) : '';
  const replyTo =
    typeof body.replyTo === 'string' ? body.replyTo.trim().slice(0, 160) : undefined;

  const result = await sendResendActivityEmail({
    eventType,
    title,
    summary,
    details,
    pagePath,
    replyTo,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      sent: result.sent,
      skipped: Boolean(result.skipped),
    }),
    { status: 202, headers }
  );
});
