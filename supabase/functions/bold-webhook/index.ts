// Supabase Edge Function: Bold Colombia Webhook Receiver
// Deploy:
//   supabase secrets set BOLD_WEBHOOK_SECRET="TU_LLAVE_SECRETA_WEBHOOK"
//   supabase functions deploy bold-webhook --no-verify-jwt
//
// Webhook URL to configure in Bold Dashboard:
//   https://<TU-PROJECT-REF>.supabase.co/functions/v1/bold-webhook

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyBoldSignature(
  rawBody: Uint8Array,
  signatureHeader: string,
  secret: string
): Promise<boolean> {
  const cleanSig = signatureHeader.trim().toLowerCase();
  if (!cleanSig || !secret) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // Bold signs the base64-encoded raw request body (and some integrations verify raw bytes)
  const b64Bytes = encoder.encode(toBase64(rawBody));
  const sigFromBase64 = toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, b64Bytes)));
  if (timingSafeEqualStr(cleanSig, sigFromBase64)) return true;

  const sigFromRaw = toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody)));
  return timingSafeEqualStr(cleanSig, sigFromRaw);
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const webhookSecret =
    (Deno.env.get('BOLD_WEBHOOK_SECRET') ?? '').trim() ||
    (Deno.env.get('BOLD_SECRET_KEY') ?? '').trim();
  const sandboxMode = (Deno.env.get('BOLD_SANDBOX_MODE') ?? '').trim().toLowerCase() === 'true';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase service credentials missing.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rawBuffer = new Uint8Array(await req.arrayBuffer());
  const signatureHeader = req.headers.get('x-bold-signature') ?? '';

  if (!webhookSecret && !sandboxMode) {
    return new Response(JSON.stringify({ error: 'BOLD_WEBHOOK_SECRET is not configured.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (webhookSecret) {
    if (!signatureHeader) {
      return new Response(JSON.stringify({ error: 'Missing x-bold-signature header.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const valid = await verifyBoldSignature(rawBuffer, signatureHeader, webhookSecret);
    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid Bold webhook signature.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBuffer)) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const eventType = String(event.type ?? '').trim().toUpperCase();
  const webhookEventId = String(event.id ?? '').trim().slice(0, 120);
  const boldSubject = String(event.subject ?? '').trim().slice(0, 80);
  const dataObj =
    event.data && typeof event.data === 'object' ? (event.data as Record<string, unknown>) : {};
  const metadataObj =
    dataObj.metadata && typeof dataObj.metadata === 'object'
      ? (dataObj.metadata as Record<string, unknown>)
      : {};
  const amountObj =
    dataObj.amount && typeof dataObj.amount === 'object'
      ? (dataObj.amount as Record<string, unknown>)
      : {};
  const cardObj =
    dataObj.card && typeof dataObj.card === 'object'
      ? (dataObj.card as Record<string, unknown>)
      : {};

  let mappedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'PENDING' = 'PENDING';
  if (eventType === 'SALE_APPROVED' || eventType === 'APPROVED' || eventType === 'PAID') {
    mappedStatus = 'APPROVED';
  } else if (eventType === 'SALE_REJECTED' || eventType === 'REJECTED' || eventType === 'FAILED') {
    mappedStatus = 'REJECTED';
  } else if (eventType === 'VOID_APPROVED' || eventType === 'VOIDED' || eventType === 'CANCELLED') {
    mappedStatus = 'VOIDED';
  }

  const metadataReference = String(metadataObj.reference ?? dataObj.reference ?? boldSubject)
    .trim()
    .slice(0, 120);
  const boldPaymentId = String(dataObj.payment_id ?? '').trim().slice(0, 120);
  const paymentMethod = String(dataObj.payment_method ?? '').trim().slice(0, 60);
  const cardBrand = String(cardObj.brand ?? '').trim().slice(0, 60);
  const rawTotal = Number(amountObj.total ?? dataObj.total ?? 0);
  const amountCop = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;
  const currency = String(amountObj.currency ?? 'COP').trim().toUpperCase() || 'COP';
  const transactionDate = String(dataObj.transaction_date ?? '').trim().slice(0, 80);
  const formattedCop = amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : '';

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Idempotency check
  if (webhookEventId) {
    const { data: existing } = await supabase
      .from('bold_payments')
      .select('id, status')
      .eq('webhook_event_id', webhookEventId)
      .maybeSingle();
    if (existing) {
      return new Response(
        JSON.stringify({ received: true, status: existing.status, duplicate: true }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  // Try matching an invoice in public.payments by reference (or ULEP-<cedula>-<ref> orderId)
  let matchedInvoiceId = '';
  let matchedCedula = '';
  let matchedRef = metadataReference;

  const orderMatch = /^ULEP-([0-9]{5,15})-([A-Za-z0-9-]+?)(?:-[0-9]{4,})?$/i.exec(
    metadataReference
  );
  if (orderMatch) {
    matchedCedula = orderMatch[1];
    matchedRef = orderMatch[2];
  }

  if (matchedRef) {
    const query = supabase
      .from('payments')
      .select('id, cedula, reference, is_paid')
      .ilike('reference', matchedRef)
      .limit(1);
    const { data: paymentRows } = await (matchedCedula ? query.eq('cedula', matchedCedula) : query);
    const matchedPayment = paymentRows?.[0];
    if (matchedPayment) {
      matchedInvoiceId = String(matchedPayment.id);
      matchedCedula = String(matchedPayment.cedula);
      matchedRef = String(matchedPayment.reference);
      if (mappedStatus === 'APPROVED' && !matchedPayment.is_paid) {
        await supabase
          .from('payments')
          .update({ is_paid: true, updated_by: 'bold-webhook' })
          .eq('id', matchedPayment.id);
      }
    }
  }

  const { error: insertErr } = await supabase.from('bold_payments').insert({
    payment_link_id: metadataReference.startsWith('LNK_') ? metadataReference : '',
    invoice_id: matchedInvoiceId,
    cedula: matchedCedula,
    reference: matchedRef || boldSubject || boldPaymentId,
    concept: 'Pago recibido vía Webhook Bold',
    amount_display: formattedCop,
    amount_cop: String(amountCop),
    currency,
    status: mappedStatus,
    event_type: eventType || 'UNKNOWN',
    bold_payment_id: boldPaymentId,
    bold_subject: boldSubject,
    payment_method: paymentMethod,
    card_brand: cardBrand,
    webhook_event_id: webhookEventId,
    transaction_date: transactionDate,
    firestore_synced: Boolean(matchedInvoiceId && mappedStatus === 'APPROVED'),
  });

  if (insertErr) {
    console.error('Supabase bold_payments insert failed:', insertErr);
    return new Response(JSON.stringify({ error: 'Database error storing webhook.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({ received: true, status: mappedStatus, duplicate: false }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
