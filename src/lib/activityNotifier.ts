import { resolveApiUrl } from './apiUrl';

export type ClientActivityEventType =
  | 'pago'
  | 'donacion'
  | 'conversacion'
  | 'pqrs'
  | 'empresa'
  | 'curso'
  | 'encuesta'
  | 'paz_y_salvo'
  | 'actividad';

export interface ClientActivityDetail {
  label: string;
  value: string;
}

export interface ClientActivityPayload {
  eventType: ClientActivityEventType;
  title: string;
  summary: string;
  details?: ClientActivityDetail[];
  pagePath?: string;
  replyTo?: string;
}

/**
 * Dispatches a non-blocking site activity summary to the backend Resend mailer.
 * Never throws or blocks user interactions if offline or email delivery is unconfigured.
 */
export function notifySiteActivity(payload: ClientActivityPayload): void {
  if (typeof window === 'undefined') return;

  const pagePath =
    payload.pagePath ||
    `${window.location.pathname || '/'}${window.location.hash || ''}`.slice(0, 160);

  const body = JSON.stringify({
    eventType: payload.eventType,
    title: payload.title.slice(0, 160),
    summary: payload.summary.slice(0, 800),
    details: (payload.details ?? [])
      .filter((item) => item.label && item.value)
      .slice(0, 12)
      .map((item) => ({
        label: item.label.slice(0, 60),
        value: item.value.slice(0, 500),
      })),
    pagePath,
    replyTo: payload.replyTo?.trim().slice(0, 160) || undefined,
  });

  try {
    void fetch(resolveApiUrl('/api/notifications/activity'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
      keepalive: true,
    }).catch(() => {
      // Ignore network errors so user flows are never disrupted
    });
  } catch {
    // Ignore unexpected browser errors
  }
}
