import {
  API_BASE_URL,
  resolveApiUrl,
  resolveSupabaseEdgeFunction,
  shouldUseSameOriginApi,
} from './apiUrl';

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

async function postToExpressApi(body: string): Promise<boolean> {
  try {
    const res = await fetch(resolveApiUrl('/api/notifications/activity'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
      keepalive: true,
    });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.toLowerCase().includes('application/json')) return false;
    const json = (await res.json().catch(() => null)) as { sent?: boolean; ok?: boolean } | null;
    return Boolean(json?.sent || json?.ok);
  } catch {
    return false;
  }
}

async function postToSupabaseEdge(body: string): Promise<boolean> {
  const edgeFn = resolveSupabaseEdgeFunction('resend-notify');
  if (!edgeFn) return false;
  try {
    const res = await fetch(edgeFn.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: edgeFn.anonKey,
        Authorization: `Bearer ${edgeFn.anonKey}`,
      },
      body,
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Dispatches a non-blocking site activity summary to Resend via Express API or
 * Supabase Edge Function (`resend-notify`) depending on deployment environment.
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

  void (async () => {
    const preferEdge = !shouldUseSameOriginApi() && Boolean(resolveSupabaseEdgeFunction('resend-notify'));
    if (preferEdge) {
      const sentViaEdge = await postToSupabaseEdge(body);
      if (!sentViaEdge && API_BASE_URL) {
        await postToExpressApi(body);
      }
      return;
    }

    const sentViaExpress = await postToExpressApi(body);
    if (!sentViaExpress) {
      await postToSupabaseEdge(body);
    }
  })().catch(() => {
    // Ignore unexpected errors so user flows are never disrupted
  });
}
