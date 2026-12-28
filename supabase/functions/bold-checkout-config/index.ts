// Supabase Edge Function: Signed Bold Botón de Pagos Checkout Config
// Deploy:
//   supabase secrets set BOLD_API_KEY="TU_LLAVE_DE_IDENTIDAD" BOLD_SECRET_KEY="TU_LLAVE_SECRETA"
//   supabase functions deploy bold-checkout-config --no-verify-jwt
//
// Works seamlessly for static GitHub Pages deployments (https://fundacionulep.fun)
// as well as full-stack deployments, keeping BOLD_SECRET_KEY strictly server-side.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const INVOICE_ID_REGEX = /^[A-Za-z0-9._:-]{1,120}$/;
const BOLD_TX_ID_REGEX = /^[A-Za-z0-9_-]{4,120}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOLD_LINK_API_URL = 'https://integrations.api.bold.co/online/link/v1';
const BOLD_PAYMENT_VOUCHER_URL = 'https://payments.api.bold.co/v2/payment-voucher';
const BOLD_ONLINE_API_URL = 'https://api.online.payments.bold.co';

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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
    'Access-Control-Max-Age': '600',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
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

  const boldApiKey = normalizeSecret(
    Deno.env.get('BOLD_API_KEY') ??
      Deno.env.get('BOLD_IDENTITY_KEY') ??
      Deno.env.get('BOLD_PUBLIC_API_KEY')
  );
  const boldSecretKey = normalizeSecret(
    Deno.env.get('BOLD_SECRET_KEY') ?? Deno.env.get('BOLD_INTEGRITY_KEY')
  );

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

  const mode =
    body.mode === 'donation' ? 'donation' : body.mode === 'verify' ? 'verify' : 'invoice';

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

  if (mode === 'verify') {
    const orderId = String(body.orderId ?? body.transactionId ?? '').trim();
    if (!BOLD_TX_ID_REGEX.test(orderId)) {
      return new Response(
        JSON.stringify({ error: 'Identificador de transacción Bold inválido.' }),
        { status: 400, headers }
      );
    }

    const supabase = supabaseUrl && serviceRoleKey ? createClient(supabaseUrl, serviceRoleKey) : null;
    let existingRow: Record<string, unknown> | null = null;
    if (supabase) {
      const { data: rows } = await supabase
        .from('bold_payments')
        .select('*')
        .or(`payment_link_id.eq.${orderId},bold_payment_id.eq.${orderId},reference.eq.${orderId}`)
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

      if (supabase && normalizedStatus !== 'PENDING') {
        const persistedStatus =
          normalizedStatus === 'APPROVED'
            ? 'APPROVED'
            : normalizedStatus === 'VOIDED'
            ? 'VOIDED'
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
        if (persistedStatus === 'APPROVED' && UUID_REGEX.test(knownInvoiceId)) {
          const { error: patchErr } = await supabase
            .from('payments')
            .update({ is_paid: true, updated_by: 'bold-api-verify' })
            .eq('id', knownInvoiceId);
          if (!patchErr) invoiceSynced = true;
        }

        if (existingRow?.id) {
          await supabase
            .from('bold_payments')
            .update({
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
        ? `Donación La Fundación ULEP - ${donorName}`
        : 'Donación voluntaria La Fundación ULEP'
    ).slice(0, 100);

    if (supabaseUrl && serviceRoleKey) {
      try {
        const supabase = createClient(supabaseUrl, serviceRoleKey);
        await supabase.from('bold_payments').insert({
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
      } catch {
        // Non-blocking audit log
      }
    }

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
    rawConcept ? `Factura ${reference} - ${rawConcept}` : `Factura ${reference} - La Fundación ULEP`
  ).slice(0, 100);

  if (supabaseUrl && serviceRoleKey) {
    try {
      const supabase = createClient(supabaseUrl, serviceRoleKey);
      await supabase.from('bold_payments').insert({
        payment_link_id: orderId,
        checkout_url: 'https://checkout.bold.co/library/boldPaymentButton.js',
        invoice_id: invoiceId,
        cedula: rawCedula,
        reference,
        concept: rawConcept || 'Pago institucional La Fundación ULEP',
        amount_display: rawAmount || `$${amountCop.toLocaleString('es-CO')}`,
        amount_cop: amountStr,
        currency,
        status: 'PENDING',
        event_type: 'SESSION_CREATED',
        firestore_synced: false,
      });
    } catch {
      // Non-blocking audit log
    }
  }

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
    }),
    { status: 201, headers }
  );
});
