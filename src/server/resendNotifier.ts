import crypto from 'crypto';

export type ActivityEventType =
  | 'pago'
  | 'donacion'
  | 'conversacion'
  | 'pqrs'
  | 'empresa'
  | 'curso'
  | 'encuesta'
  | 'paz_y_salvo'
  | 'actividad';

export interface ActivityDetailItem {
  label: string;
  value: string;
}

export interface ResendActivityNotification {
  eventType: ActivityEventType;
  title: string;
  summary: string;
  details?: ActivityDetailItem[];
  pagePath?: string;
  replyTo?: string;
  dedupeKey?: string;
}

export interface ResendSendResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  id?: string;
  from?: string;
  to?: string;
}

const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_NOTIFY_EMAIL = 'fundacionulep@gmail.com';
const DEFAULT_FROM_EMAIL = 'Fundación ULEP <onboarding@resend.dev>';
const EMAIL_REGEX = /^[^\s@<>,"']+@[^\s@<>,"']+\.[^\s@<>,"']+$/;

const EVENT_META: Record<
  ActivityEventType,
  { badge: string; accent: string; bg: string }
> = {
  pago: { badge: 'Pago / Transacción', accent: '#047857', bg: '#ecfdf5' },
  donacion: { badge: 'Donación', accent: '#0369a1', bg: '#f0f9ff' },
  conversacion: { badge: 'Conversación / Chat', accent: '#1d4ed8', bg: '#eff6ff' },
  pqrs: { badge: 'Solicitud PQRS', accent: '#b45309', bg: '#fffbeb' },
  empresa: { badge: 'Alianza Empresarial', accent: '#4338ca', bg: '#eef2ff' },
  curso: { badge: 'Inscripción a Curso', accent: '#0f766e', bg: '#f0fdfa' },
  encuesta: { badge: 'Encuesta / Formulario', accent: '#7c3aed', bg: '#f5f3ff' },
  paz_y_salvo: { badge: 'Paz y Salvo', accent: '#1e3a8a', bg: '#eff6ff' },
  actividad: { badge: 'Actividad en el Sitio', accent: '#334155', bg: '#f8fafc' },
};

const recentDedupeMap = new Map<string, number>();
const DEDUPE_TTL_MS = 30 * 1000;
const sessionMessageCooldownMap = new Map<string, number>();
const SESSION_MSG_COOLDOWN_MS = 2 * 60 * 1000;

function normalizeEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function getResendConfig() {
  const rawKey = normalizeEnvValue(process.env.RESEND_API_KEY);
  const apiKey = rawKey.replace(/^Bearer\s+/i, '').trim();
  const toEmail = DEFAULT_NOTIFY_EMAIL;
  const rawFrom = normalizeEnvValue(process.env.RESEND_FROM_EMAIL);
  let fromEmail = DEFAULT_FROM_EMAIL;
  if (rawFrom && rawFrom.includes('@')) {
    fromEmail = rawFrom.includes('<') ? rawFrom : `Fundación ULEP <${rawFrom}>`;
  }
  return { apiKey, toEmail, fromEmail };
}

export function isResendConfigured(): boolean {
  const { apiKey } = getResendConfig();
  return apiKey.length >= 10;
}

export function sanitizeHeaderLine(value: string, maxLen: number): string {
  return value
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBogotaTimestamp(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function cleanupExpiredMaps(now: number) {
  if (recentDedupeMap.size > 500) {
    for (const [key, expiresAt] of recentDedupeMap.entries()) {
      if (expiresAt <= now) recentDedupeMap.delete(key);
    }
  }
  if (sessionMessageCooldownMap.size > 500) {
    for (const [key, expiresAt] of sessionMessageCooldownMap.entries()) {
      if (expiresAt <= now) sessionMessageCooldownMap.delete(key);
    }
  }
}

export function shouldNotifyChatFollowup(sessionId: string): boolean {
  const now = Date.now();
  cleanupExpiredMaps(now);
  const nextAllowed = sessionMessageCooldownMap.get(sessionId) ?? 0;
  if (now < nextAllowed) return false;
  sessionMessageCooldownMap.set(sessionId, now + SESSION_MSG_COOLDOWN_MS);
  return true;
}

function isDuplicateEvent(dedupeKey: string): boolean {
  const now = Date.now();
  cleanupExpiredMaps(now);
  const expiresAt = recentDedupeMap.get(dedupeKey);
  if (expiresAt && expiresAt > now) {
    return true;
  }
  recentDedupeMap.set(dedupeKey, now + DEDUPE_TTL_MS);
  return false;
}

function buildEmailBodies(payload: ResendActivityNotification) {
  const meta = EVENT_META[payload.eventType] ?? EVENT_META.actividad;
  const timestamp = formatBogotaTimestamp();
  const safeTitle = sanitizeHeaderLine(payload.title, 160);
  const safeSummary = payload.summary.trim().slice(0, 1200);
  const safePagePath = payload.pagePath ? sanitizeHeaderLine(payload.pagePath, 180) : '';
  const cleanDetails = (payload.details ?? [])
    .filter((d) => d && typeof d.label === 'string' && typeof d.value === 'string')
    .map((d) => ({
      label: sanitizeHeaderLine(d.label, 80),
      value: d.value.trim().slice(0, 600),
    }))
    .filter((d) => d.label && d.value)
    .slice(0, 15);

  const subject = sanitizeHeaderLine(
    `[Fundación ULEP · ${meta.badge}] ${safeTitle}`,
    190
  );

  const detailRowsHtml = cleanDetails
    .map(
      (item) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#334155;font-size:13px;width:34%;vertical-align:top;">
            ${escapeHtml(item.label)}
          </td>
          <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;white-space:pre-line;word-break:break-word;">
            ${escapeHtml(item.value)}
          </td>
        </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
            <tr>
              <td style="background-color:#172554;padding:20px 24px;">
                <p style="margin:0;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;font-weight:700;">
                  Resumen automático · Sitio Web Oficial
                </p>
                <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;color:#ffffff;font-weight:800;">
                  FUNDACIÓN ULEP
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <div style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${meta.bg};color:${meta.accent};font-size:12px;font-weight:700;margin-bottom:12px;">
                  ${escapeHtml(meta.badge)}
                </div>
                <h2 style="margin:0 0 10px;font-size:18px;line-height:1.35;color:#0f172a;">
                  ${escapeHtml(safeTitle)}
                </h2>
                <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;white-space:pre-line;">
                  ${escapeHtml(safeSummary)}
                </p>
                ${
                  detailRowsHtml
                    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;border-collapse:separate;border-spacing:0;margin-bottom:18px;">
                        ${detailRowsHtml}
                      </table>`
                    : ''
                }
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border-radius:8px;padding:12px 14px;font-size:12px;color:#475569;">
                  <tr>
                    <td>
                      <strong>Fecha y hora (Colombia):</strong> ${escapeHtml(timestamp)}
                      ${
                        safePagePath
                          ? `<br /><strong>Sección:</strong> ${escapeHtml(safePagePath)}`
                          : ''
                      }
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 24px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">
                Notificación generada automáticamente desde la página web de la FUNDACIÓN ULEP.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const detailsText = cleanDetails.map((d) => `- ${d.label}: ${d.value}`).join('\n');
  const text = [
    `FUNDACIÓN ULEP — ${meta.badge}`,
    safeTitle,
    '',
    safeSummary,
    ...(detailsText ? ['', 'Detalles:', detailsText] : []),
    '',
    `Fecha y hora (Colombia): ${timestamp}`,
    ...(safePagePath ? [`Sección: ${safePagePath}`] : []),
  ].join('\n');

  return { subject, html, text };
}

export async function sendActivitySummaryEmail(
  payload: ResendActivityNotification
): Promise<ResendSendResult> {
  const { apiKey, toEmail, fromEmail } = getResendConfig();
  if (!apiKey) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY_NOT_CONFIGURED' };
  }

  const fingerprint =
    payload.dedupeKey ||
    crypto
      .createHash('sha256')
      .update(`${payload.eventType}|${payload.title}|${payload.summary.slice(0, 200)}`)
      .digest('hex');

  if (isDuplicateEvent(fingerprint)) {
    return { sent: false, skipped: true, reason: 'DUPLICATE_SUPPRESSED' };
  }

  const { subject, html, text } = buildEmailBodies(payload);
  const cleanReplyTo =
    payload.replyTo && EMAIL_REGEX.test(payload.replyTo.trim())
      ? payload.replyTo.trim().slice(0, 160)
      : undefined;

  const body: Record<string, unknown> = {
    from: fromEmail,
    to: [toEmail],
    subject,
    html,
    text,
  };
  if (cleanReplyTo) {
    body.reply_to = cleanReplyTo;
  }

  try {
    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await response.json().catch(() => null)) as {
      id?: string;
      message?: string;
      name?: string;
    } | null;

    if (!response.ok) {
      console.warn(
        `[Resend] No se pudo enviar notificación (${payload.eventType}) HTTP ${response.status}: ${
          data?.message || response.statusText
        }`
      );
      return {
        sent: false,
        reason: data?.message || `HTTP_${response.status}`,
      };
    }

    return {
      sent: true,
      id: typeof data?.id === 'string' ? data.id : undefined,
      from: fromEmail,
      to: toEmail,
    };
  } catch (error) {
    console.warn(
      `[Resend] Error de red enviando notificación (${payload.eventType}):`,
      error instanceof Error ? error.message : String(error)
    );
    return { sent: false, reason: 'NETWORK_ERROR' };
  }
}

export async function getResendDiagnostics(): Promise<{
  configured: boolean;
  fromEmail: string;
  toEmail: string;
  domains: Array<{ name: string; status: string }>;
  recentEmails: Array<{
    id: string;
    from: string;
    to: string[];
    subject: string;
    lastEvent: string;
    createdAt: string;
  }>;
  error?: string;
}> {
  const { apiKey, toEmail, fromEmail } = getResendConfig();
  if (!apiKey) {
    return {
      configured: false,
      fromEmail,
      toEmail,
      domains: [],
      recentEmails: [],
      error: 'RESEND_API_KEY_NOT_CONFIGURED',
    };
  }

  try {
    const [emailsRes, domainsRes] = await Promise.all([
      fetch(RESEND_API_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      }),
      fetch('https://api.resend.com/domains', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    const domainsJson = (await domainsRes.json().catch(() => null)) as {
      data?: Array<{ name?: string; status?: string }>;
      message?: string;
    } | null;
    const emailsJson = (await emailsRes.json().catch(() => null)) as {
      data?: Array<{
        id?: string;
        from?: string;
        to?: string[];
        subject?: string;
        last_event?: string;
        created_at?: string;
      }>;
      message?: string;
    } | null;

    const domains = Array.isArray(domainsJson?.data)
      ? domainsJson.data.map((d) => ({
          name: String(d.name ?? ''),
          status: String(d.status ?? ''),
        }))
      : [];

    const recentEmails = Array.isArray(emailsJson?.data)
      ? emailsJson.data.slice(0, 8).map((e) => ({
          id: String(e.id ?? ''),
          from: String(e.from ?? ''),
          to: Array.isArray(e.to) ? e.to.map(String) : [],
          subject: String(e.subject ?? ''),
          lastEvent: String(e.last_event ?? ''),
          createdAt: String(e.created_at ?? ''),
        }))
      : [];

    const errParts: string[] = [];
    if (!emailsRes.ok) errParts.push(`emails HTTP ${emailsRes.status}: ${emailsJson?.message || emailsRes.statusText}`);
    if (!domainsRes.ok) errParts.push(`domains HTTP ${domainsRes.status}: ${domainsJson?.message || domainsRes.statusText}`);

    return {
      configured: true,
      fromEmail,
      toEmail,
      domains,
      recentEmails,
      ...(errParts.length > 0 ? { error: errParts.join(' | ') } : {}),
    };
  } catch (error) {
    return {
      configured: true,
      fromEmail,
      toEmail,
      domains: [],
      recentEmails: [],
      error: error instanceof Error ? error.message : 'NETWORK_ERROR',
    };
  }
}

export function notifyActivityInBackground(payload: ResendActivityNotification): void {
  void sendActivitySummaryEmail(payload).catch((err) => {
    console.warn(
      '[Resend] Excepción inesperada en notificación:',
      err instanceof Error ? err.message : String(err)
    );
  });
}
