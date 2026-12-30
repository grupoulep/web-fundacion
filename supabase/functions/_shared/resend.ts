// Shared Resend activity email helper for Supabase Edge Functions (Deno runtime)
// Keeps RESEND_API_KEY strictly server-side and locks destination to fundacionulep@gmail.com.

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

export interface ResendActivityPayload {
  eventType: ActivityEventType;
  title: string;
  summary: string;
  details?: ActivityDetailItem[];
  pagePath?: string;
  replyTo?: string;
  dedupeKey?: string;
}

const RESEND_API_URL = 'https://api.resend.com/emails';
const LOCKED_NOTIFY_EMAIL = 'fundacionulep@gmail.com';
const DEFAULT_VERIFIED_FROM = 'Fundación ULEP <security@fundacionulep.fun>';
const SANDBOX_FALLBACK_FROM = 'Fundación ULEP <onboarding@resend.dev>';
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

function sanitizeHeaderLine(value: string, maxLen: number): string {
  return value
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(value: string): string {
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

function isDuplicate(key: string): boolean {
  const now = Date.now();
  if (recentDedupeMap.size > 300) {
    for (const [k, exp] of recentDedupeMap.entries()) {
      if (exp <= now) recentDedupeMap.delete(k);
    }
  }
  const exp = recentDedupeMap.get(key);
  if (exp && exp > now) return true;
  recentDedupeMap.set(key, now + DEDUPE_TTL_MS);
  return false;
}

export async function sendResendActivityEmail(
  payload: ResendActivityPayload
): Promise<{ sent: boolean; skipped?: boolean; reason?: string; id?: string }> {
  const rawKey = normalizeEnvValue(Deno.env.get('RESEND_API_KEY'));
  const apiKey = rawKey.replace(/^Bearer\s+/i, '').trim();
  if (!apiKey || apiKey.length < 10) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY_NOT_CONFIGURED' };
  }

  const dedupeKey =
    payload.dedupeKey ||
    `${payload.eventType}|${payload.title.slice(0, 100)}|${payload.summary.slice(0, 120)}`;
  if (isDuplicate(dedupeKey)) {
    return { sent: false, skipped: true, reason: 'DUPLICATE_SUPPRESSED' };
  }

  const rawFrom = normalizeEnvValue(Deno.env.get('RESEND_FROM_EMAIL'));
  let fromEmail = DEFAULT_VERIFIED_FROM;
  if (rawFrom && rawFrom.includes('@')) {
    fromEmail = rawFrom.includes('<') ? rawFrom : `Fundación ULEP <${rawFrom}>`;
  }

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

  const cleanReplyTo =
    payload.replyTo && EMAIL_REGEX.test(payload.replyTo.trim())
      ? payload.replyTo.trim().slice(0, 160)
      : undefined;

  const trySend = async (sender: string) => {
    const reqBody: Record<string, unknown> = {
      from: sender,
      to: [LOCKED_NOTIFY_EMAIL],
      subject,
      html,
      text,
    };
    if (cleanReplyTo) reqBody.reply_to = cleanReplyTo;

    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(reqBody),
      signal: AbortSignal.timeout(7000),
    });
    const data = (await res.json().catch(() => null)) as {
      id?: string;
      message?: string;
    } | null;
    return { ok: res.ok, status: res.status, data };
  };

  try {
    let attempt = await trySend(fromEmail);
    if (!attempt.ok && (attempt.status === 403 || attempt.status === 422) && fromEmail !== SANDBOX_FALLBACK_FROM) {
      attempt = await trySend(SANDBOX_FALLBACK_FROM);
    }
    if (!attempt.ok) {
      console.warn(
        `[Resend Edge] Error enviando (${payload.eventType}) HTTP ${attempt.status}: ${
          attempt.data?.message || 'unknown'
        }`
      );
      return { sent: false, reason: attempt.data?.message || `HTTP_${attempt.status}` };
    }
    return {
      sent: true,
      id: typeof attempt.data?.id === 'string' ? attempt.data.id : undefined,
    };
  } catch (err) {
    console.warn(
      `[Resend Edge] Excepción de red (${payload.eventType}):`,
      err instanceof Error ? err.message : String(err)
    );
    return { sent: false, reason: 'NETWORK_ERROR' };
  }
}
