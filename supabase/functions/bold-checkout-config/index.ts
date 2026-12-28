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

  const mode = body.mode === 'donation' ? 'donation' : 'invoice';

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

  const redirectionOrigin = allowedOrigin.startsWith('https://')
    ? allowedOrigin
    : 'https://fundacionulep.fun';
  const redirectionUrl = `${redirectionOrigin}/tramites.html`;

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
    const amountStr = amountCop >= 1000 ? String(amountCop) : '';
    const integritySignature = amountStr
      ? await sha256Hex(`${orderId}${amountStr}${currency}${boldSecretKey}`)
      : '';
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
          amount_cop: amountStr || '0',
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
        amount: amountStr || undefined,
        currency,
        integritySignature: integritySignature || undefined,
        description,
        redirectionUrl,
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
      amountCop,
    }),
    { status: 201, headers }
  );
});
