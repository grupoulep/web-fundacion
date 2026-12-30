// Supabase Edge Function: Bold Colombia Webhook Receiver
// Deploy:
//   supabase secrets set BOLD_WEBHOOK_SECRET="TU_LLAVE_SECRETA_WEBHOOK"
//   supabase functions deploy bold-webhook --no-verify-jwt
//
// Webhook URL to configure in Bold Dashboard:
//   https://<TU-PROJECT-REF>.supabase.co/functions/v1/bold-webhook

import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendResendActivityEmail } from '../_shared/resend.ts';

function normalizeSecret(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val.replace(/^(?:Authorization\s*:\s*)?(?:x-api-key|bearer)\s+/i, '').trim();
}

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
  if (!/^[a-f0-9]{64}$/.test(cleanSig)) return false;

  const encoder = new TextEncoder();
  // RFC 2104: HMAC-SHA256 with empty key "" (used by Bold Sandbox) is identical to a 64-byte all-zero key.
  // Web Crypto rejects a 0-length raw HMAC key, so use 64 zero bytes when secret === "".
  const keyBytes = secret.length === 0 ? new Uint8Array(64) : encoder.encode(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // 1. Official Bold spec (https://developers.bold.co/webhook): HMAC-SHA256 over Base64-encoded raw body
  const b64Bytes = encoder.encode(toBase64(rawBody));
  const sigFromBase64 = toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, b64Bytes)));
  if (timingSafeEqualStr(cleanSig, sigFromBase64)) return true;

  // 2. Compatibility fallback: HMAC-SHA256 over raw UTF-8 bytes
  const sigFromRaw = toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody)));
  return timingSafeEqualStr(cleanSig, sigFromRaw);
}

function parseBoldWebhookTimestamp(
  dataObj: Record<string, unknown>,
  event: Record<string, unknown>
): string {
  const explicitDate = String(
    dataObj.created_at ?? dataObj.transaction_date ?? event.transaction_date ?? ''
  ).trim();
  if (explicitDate) return explicitDate.slice(0, 80);

  const rawTime = event.time;
  if (typeof rawTime === 'string' && rawTime.trim()) {
    const trimmed = rawTime.trim();
    if (/^\d{9,22}$/.test(trimmed)) {
      try {
        const big = BigInt(trimmed);
        let ms: number;
        if (trimmed.length >= 17) ms = Number(big / 1_000_000n);
        else if (trimmed.length >= 14) ms = Number(big / 1_000n);
        else if (trimmed.length >= 11) ms = Number(big);
        else ms = Number(big * 1_000n);
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) return d.toISOString();
      } catch {
        // fall through
      }
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) return new Date(parsedMs).toISOString();
  } else if (typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime > 0) {
    let ms = rawTime;
    if (rawTime >= 1e17) ms = Math.floor(rawTime / 1_000_000);
    else if (rawTime >= 1e14) ms = Math.floor(rawTime / 1_000);
    else if (rawTime < 1e11) ms = Math.floor(rawTime * 1_000);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  return new Date().toISOString();
}

function parseCopAmount(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function extractFromDescription(description: string): { ref: string; cedula: string } {
  const refMatch = /Factura\s+([A-Za-z0-9._-]{2,60})/i.exec(description);
  const ccMatch = /(?:C\.?C\.?|CC)\s*([0-9]{5,15})/i.exec(description);
  return {
    ref: refMatch?.[1]?.trim() || '',
    cedula: ccMatch?.[1]?.trim() || '',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'POST' },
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
  const secretCandidates = Array.from(
    new Set(
      [
        normalizeSecret(Deno.env.get('BOLD_WEBHOOK_SECRET')),
        normalizeSecret(Deno.env.get('BOLD_SECRET_KEY') ?? Deno.env.get('BOLD_INTEGRITY_KEY')),
        normalizeSecret(Deno.env.get('BOLD_API_KEY') ?? Deno.env.get('BOLD_IDENTITY_KEY')),
      ].filter((s) => Boolean(s) && !/^https?:\/\//i.test(s))
    )
  );
  const sandboxMode =
    (Deno.env.get('BOLD_SANDBOX_MODE') ?? Deno.env.get('BOLD_SANDBOX') ?? '')
      .trim()
      .toLowerCase() === 'true';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase service credentials missing.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rawBuffer = new Uint8Array(await req.arrayBuffer());
  const signatureHeader = req.headers.get('x-bold-signature') ?? '';

  if (secretCandidates.length === 0 && !sandboxMode) {
    return new Response(JSON.stringify({ error: 'BOLD_WEBHOOK_SECRET is not configured.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!signatureHeader) {
    return new Response(JSON.stringify({ error: 'Missing x-bold-signature header.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Always verify signature: try configured secrets, and in sandbox mode also try "" per Bold docs
  const keysToVerify = sandboxMode ? [...secretCandidates, ''] : secretCandidates;
  let valid = false;
  for (const secret of keysToVerify) {
    if (await verifyBoldSignature(rawBuffer, signatureHeader, secret)) {
      valid = true;
      break;
    }
  }
  if (!valid) {
    return new Response(JSON.stringify({ error: 'Invalid Bold webhook signature.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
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
  const topMetadataObj =
    event.metadata && typeof event.metadata === 'object'
      ? (event.metadata as Record<string, unknown>)
      : {};
  const nestedMetadataObj =
    dataObj.metadata && typeof dataObj.metadata === 'object'
      ? (dataObj.metadata as Record<string, unknown>)
      : {};
  const metadataObj = { ...topMetadataObj, ...nestedMetadataObj };
  const topAmountObj =
    event.amount && typeof event.amount === 'object'
      ? (event.amount as Record<string, unknown>)
      : {};
  const nestedAmountObj =
    dataObj.amount && typeof dataObj.amount === 'object'
      ? (dataObj.amount as Record<string, unknown>)
      : {};
  const amountObj = { ...topAmountObj, ...nestedAmountObj };
  const topCardObj =
    event.card && typeof event.card === 'object' ? (event.card as Record<string, unknown>) : {};
  const nestedCardObj =
    dataObj.card && typeof dataObj.card === 'object'
      ? (dataObj.card as Record<string, unknown>)
      : {};
  const cardObj = { ...topCardObj, ...nestedCardObj };

  let mappedStatus: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING' = 'PENDING';
  if (eventType === 'SALE_APPROVED' || eventType === 'APPROVED' || eventType === 'PAID') {
    mappedStatus = 'APPROVED';
  } else if (eventType === 'SALE_REJECTED' || eventType === 'REJECTED' || eventType === 'FAILED') {
    mappedStatus = 'REJECTED';
  } else if (eventType === 'VOID_APPROVED' || eventType === 'VOIDED' || eventType === 'CANCELLED') {
    mappedStatus = 'VOIDED';
  } else if (eventType === 'SALE_EXPIRED' || eventType === 'EXPIRED') {
    mappedStatus = 'EXPIRED';
  }

  const descriptionText = String(dataObj.description ?? event.description ?? '').trim();
  const descExtracted = extractFromDescription(descriptionText);

  const boldPaymentId = String(dataObj.payment_id ?? event.payment_id ?? '').trim().slice(0, 120);
  const paymentMethod = String(dataObj.payment_method ?? event.payment_method ?? '')
    .trim()
    .slice(0, 60);
  const cardBrand = String(cardObj.franchise ?? cardObj.brand ?? '').trim().slice(0, 60);
  const rawTotal = Number(
    amountObj.total ?? amountObj.total_amount ?? dataObj.total ?? event.total ?? 0
  );
  const amountCop = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;
  const currency = String(amountObj.currency ?? 'COP').trim().toUpperCase().slice(0, 10) || 'COP';
  const transactionDate = parseBoldWebhookTimestamp(dataObj, event);
  const formattedCop = amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')}` : '';

  const candidateRefs = Array.from(
    new Set(
      [
        String(metadataObj.reference ?? '').trim(),
        String(metadataObj.reference_id ?? '').trim(),
        String(dataObj.reference_id ?? event.reference_id ?? '').trim(),
        String(dataObj.order_id ?? event.order_id ?? '').trim(),
        String(dataObj.payment_link ?? event.payment_link ?? '').trim(),
        String(dataObj.reference ?? event.reference ?? '').trim(),
        descExtracted.ref,
        boldSubject,
        boldPaymentId,
      ].filter(Boolean)
    )
  );
  const metadataReference = (candidateRefs[0] || boldSubject).slice(0, 120);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  // Idempotency check (self-heal if already stored as APPROVED but invoice wasn't synced yet)
  let existingDuplicateId: number | null = null;
  if (webhookEventId) {
    const { data: existing } = await supabase
      .from('bold_payments')
      .select('id, status, firestore_synced')
      .eq('webhook_event_id', webhookEventId)
      .maybeSingle();
    if (existing) {
      if (existing.firestore_synced || mappedStatus !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            received: true,
            status: existing.status,
            invoicePaid: Boolean(existing.firestore_synced),
            duplicate: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      existingDuplicateId = Number(existing.id);
    }
  }

  const normalizeRefKey = (raw: string) => raw.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const quotePostgrestFilterVal = (raw: string): string =>
    `"${raw.replace(/[\r\n\0]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

  // Locate existing session in bold_payments using two-stage matching:
  // Stage 1: Exact order/payment match (payment_link_id or bold_payment_id) so separate attempts
  // for the same invoice reference never overwrite an earlier APPROVED payment.
  let existingPending: {
    id: number;
    invoice_id: string;
    cedula: string;
    reference: string;
    status: string;
    firestore_synced?: boolean;
  } | null = null;
  const primaryOrderCandidates = candidateRefs.filter(
    (c) =>
      /^ULEP-/i.test(c) ||
      /^DON-ULEP-/i.test(c) ||
      /^LNK_/i.test(c) ||
      (boldPaymentId && c === boldPaymentId)
  );
  if (candidateRefs.length > 0) {
    const exactClauses = candidateRefs
      .slice(0, 6)
      .flatMap((c) => {
        const q = quotePostgrestFilterVal(c);
        return [`payment_link_id.eq.${q}`, `bold_payment_id.eq.${q}`];
      })
      .join(',');
    const { data: exactRows } = await supabase
      .from('bold_payments')
      .select('id, invoice_id, cedula, reference, status, firestore_synced')
      .or(exactClauses)
      .order('created_at', { ascending: false })
      .limit(1);
    if (exactRows?.[0]) {
      existingPending = exactRows[0] as {
        id: number;
        invoice_id: string;
        cedula: string;
        reference: string;
        status: string;
        firestore_synced?: boolean;
      };
    } else if (primaryOrderCandidates.length === 0) {
      // Stage 2 fallback: only when webhook has no explicit order/link ID, match a PENDING row by reference
      const refClauses = candidateRefs
        .slice(0, 5)
        .map((c) => `reference.eq.${quotePostgrestFilterVal(c)}`)
        .join(',');
      const { data: pendingRefRows } = await supabase
        .from('bold_payments')
        .select('id, invoice_id, cedula, reference, status, firestore_synced')
        .eq('status', 'PENDING')
        .or(refClauses)
        .order('created_at', { ascending: false })
        .limit(1);
      if (pendingRefRows?.[0]) {
        existingPending = pendingRefRows[0] as {
          id: number;
          invoice_id: string;
          cedula: string;
          reference: string;
          status: string;
          firestore_synced?: boolean;
        };
      }
    }
  }

  let matchedInvoiceId = existingPending?.invoice_id || '';
  let matchedCedula = existingPending?.cedula || descExtracted.cedula || '';
  let matchedRef = existingPending?.reference || descExtracted.ref || metadataReference;

  for (const candidate of candidateRefs) {
    const orderMatch = /^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$/i.exec(candidate);
    if (orderMatch) {
      if (!matchedCedula) matchedCedula = orderMatch[1];
      if (!existingPending?.reference && !descExtracted.ref) matchedRef = orderMatch[2];
      break;
    }
  }

  const isDonationWebhook =
    matchedCedula.toUpperCase() === 'DONACION' ||
    matchedInvoiceId.toUpperCase() === 'DONACION' ||
    candidateRefs.some((c) => /^DON-ULEP-/i.test(c)) ||
    /\bdonaci[oó]n\b/i.test(descriptionText);

  // When Bold confirms SALE_APPROVED for an invoice (never donations), mark it paid in public.payments
  let paymentMarkedPaid = Boolean(existingPending?.firestore_synced);
  if (mappedStatus === 'APPROVED' && !isDonationWebhook) {
    const markPaymentRowPaid = async (rowId: string): Promise<boolean> => {
      const { error: patchErr } = await supabase
        .from('payments')
        .update({ is_paid: true, updated_by: 'bold-webhook' })
        .eq('id', rowId);
      return !patchErr;
    };

    if (UUID_REGEX.test(matchedInvoiceId)) {
      const { data: foundById } = await supabase
        .from('payments')
        .select('id, cedula, reference, is_paid')
        .eq('id', matchedInvoiceId)
        .maybeSingle();
      if (foundById) {
        matchedCedula = String(foundById.cedula);
        matchedRef = String(foundById.reference);
        paymentMarkedPaid = foundById.is_paid
          ? true
          : await markPaymentRowPaid(String(foundById.id));
      }
    }

    if (!paymentMarkedPaid && matchedCedula) {
      const { data: cedulaPayments } = await supabase
        .from('payments')
        .select('id, cedula, reference, amount, is_paid')
        .eq('cedula', matchedCedula)
        .order('updated_at', { ascending: false })
        .limit(50);

      const rows = (cedulaPayments ?? []) as {
        id: string;
        cedula: string;
        reference: string;
        amount: string;
        is_paid: boolean;
      }[];
      const targetLower = matchedRef.trim().toLowerCase();
      const targetSlug = normalizeRefKey(matchedRef);

      let matchedPayment =
        rows.find((r) => r.reference.trim().toLowerCase() === targetLower) ||
        rows.find((r) => {
          const rSlug = normalizeRefKey(r.reference);
          if (!targetSlug || !rSlug) return false;
          if (rSlug === targetSlug) return true;
          // Bold orderId truncates refSlug to 18 chars: only allow prefix match for >= 16 chars
          return targetSlug.length >= 16 && rSlug.startsWith(targetSlug);
        });
      if (!matchedPayment && amountCop >= 1000) {
        const unpaidByAmount = rows.filter(
          (r) => !r.is_paid && parseCopAmount(String(r.amount ?? '')) === amountCop
        );
        if (unpaidByAmount.length === 1) matchedPayment = unpaidByAmount[0];
      }
      if (!matchedPayment && (!targetSlug || targetSlug.length < 4)) {
        const unpaidOnly = rows.filter((r) => !r.is_paid);
        if (unpaidOnly.length === 1) matchedPayment = unpaidOnly[0];
      }

      if (matchedPayment) {
        matchedInvoiceId = String(matchedPayment.id);
        matchedCedula = String(matchedPayment.cedula);
        matchedRef = String(matchedPayment.reference);
        paymentMarkedPaid = matchedPayment.is_paid
          ? true
          : await markPaymentRowPaid(String(matchedPayment.id));
      }
    }

    if (!paymentMarkedPaid && !matchedInvoiceId && matchedRef) {
      const targetLower = matchedRef.trim().toLowerCase();
      const targetSlug = normalizeRefKey(matchedRef);
      const { data: allUnpaid } = await supabase
        .from('payments')
        .select('id, cedula, reference, is_paid')
        .eq('is_paid', false)
        .order('updated_at', { ascending: false })
        .limit(200);

      const unpaidRows = (allUnpaid ?? []) as {
        id: string;
        cedula: string;
        reference: string;
        is_paid: boolean;
      }[];

      const exactMatches = unpaidRows.filter(
        (r) => r.reference.trim().toLowerCase() === targetLower
      );
      const slugMatches =
        exactMatches.length > 0
          ? exactMatches
          : targetSlug.length >= 4
            ? unpaidRows.filter((r) => normalizeRefKey(r.reference) === targetSlug)
            : [];

      if (slugMatches.length === 1) {
        const chosen = slugMatches[0];
        matchedInvoiceId = String(chosen.id);
        matchedCedula = String(chosen.cedula);
        matchedRef = String(chosen.reference);
        paymentMarkedPaid = chosen.is_paid
          ? true
          : await markPaymentRowPaid(String(chosen.id));
      }
    }
  }

  const targetRowId = existingDuplicateId ?? existingPending?.id ?? null;
  const existingStatusUpper = String(existingPending?.status ?? '').toUpperCase();
  const isProtectedApprovedDowngrade =
    existingStatusUpper === 'APPROVED' &&
    mappedStatus !== 'APPROVED' &&
    mappedStatus !== 'VOIDED';
  const effectiveStatus =
    eventType === 'VOID_REJECTED' || isProtectedApprovedDowngrade
      ? existingPending?.status || mappedStatus
      : mappedStatus;
  let dbErr: unknown = null;
  if (targetRowId !== null) {
    const updatePayload: Record<string, unknown> = {
      invoice_id: matchedInvoiceId || existingPending?.invoice_id || undefined,
      cedula: matchedCedula || existingPending?.cedula || undefined,
      reference: matchedRef || existingPending?.reference || undefined,
      amount_display: formattedCop || undefined,
      amount_cop: amountCop > 0 ? String(amountCop) : undefined,
      currency,
      event_type: eventType || 'UNKNOWN',
      bold_payment_id: boldPaymentId || undefined,
      bold_subject: boldSubject || undefined,
      payment_method: paymentMethod || undefined,
      card_brand: cardBrand || undefined,
      webhook_event_id: webhookEventId || undefined,
      transaction_date: transactionDate || new Date().toISOString(),
      firestore_synced:
        eventType === 'VOID_REJECTED' || isProtectedApprovedDowngrade
          ? Boolean(existingPending?.firestore_synced)
          : paymentMarkedPaid,
    };
    if (eventType !== 'VOID_REJECTED' && !isProtectedApprovedDowngrade) {
      updatePayload.status = mappedStatus;
    }
    const { error } = await supabase
      .from('bold_payments')
      .update(updatePayload)
      .eq('id', targetRowId);
    dbErr = error;
  } else {
    const primaryLinkId =
      candidateRefs.find(
        (c) => c.startsWith('ULEP-') || c.startsWith('DON-ULEP-') || c.startsWith('LNK_')
      ) || '';
    const { error } = await supabase.from('bold_payments').insert({
      payment_link_id: primaryLinkId.slice(0, 120),
      invoice_id: matchedInvoiceId,
      cedula: matchedCedula,
      reference: matchedRef || boldSubject || boldPaymentId,
      concept: descriptionText.slice(0, 160) || 'Pago recibido vía Webhook Bold',
      amount_display: formattedCop,
      amount_cop: String(amountCop),
      currency,
      status: effectiveStatus,
      event_type: eventType || 'UNKNOWN',
      bold_payment_id: boldPaymentId,
      bold_subject: boldSubject,
      payment_method: paymentMethod,
      card_brand: cardBrand,
      webhook_event_id: webhookEventId,
      transaction_date: transactionDate || new Date().toISOString(),
      firestore_synced: paymentMarkedPaid,
    });
    dbErr = error;
  }

  if (dbErr) {
    const errObj = dbErr as { code?: string; message?: string; details?: string };
    console.error('Supabase bold_payments save failed:', {
      code: errObj?.code,
      message: errObj?.message,
      details: errObj?.details,
    });
    return new Response(
      JSON.stringify({
        error: 'Database error storing webhook.',
        dbErrorCode: errObj?.code || '',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const alreadyRecordedSameStatus =
    Boolean(existingPending?.status) &&
    String(existingPending.status).toUpperCase() === String(effectiveStatus).toUpperCase();
  const isFinalWebhookStatus =
    eventType !== 'VOID_REJECTED' &&
    (effectiveStatus === 'APPROVED' ||
      effectiveStatus === 'REJECTED' ||
      effectiveStatus === 'VOIDED');

  if (
    existingDuplicateId === null &&
    !isProtectedApprovedDowngrade &&
    !alreadyRecordedSameStatus &&
    isFinalWebhookStatus
  ) {
    const isDonation =
      isDonationWebhook ||
      matchedCedula === 'DONACION' ||
      matchedInvoiceId === 'DONACION' ||
      /^DON/i.test(matchedRef) ||
      candidateRefs.some((c) => /^DON-ULEP-/i.test(c));
    const statusLabel =
      effectiveStatus === 'APPROVED'
        ? 'Aprobado'
        : effectiveStatus === 'REJECTED'
        ? 'Rechazado'
        : effectiveStatus === 'VOIDED'
        ? 'Anulado'
        : effectiveStatus === 'EXPIRED'
        ? 'Expirado'
        : effectiveStatus;
    const amountText =
      amountCop > 0 ? `$${amountCop.toLocaleString('es-CO')} ${currency}` : 'No informado';

    await sendResendActivityEmail({
      eventType: isDonation ? 'donacion' : 'pago',
      title: isDonation
        ? `Donación ${statusLabel.toLowerCase()} vía Bold (${amountText})`
        : `Pago ${statusLabel.toLowerCase()} vía Bold (${matchedRef || boldPaymentId || 'Sin referencia'})`,
      summary: isDonation
        ? `Bold confirmó una donación (${eventType || effectiveStatus}) por ${amountText}.`
        : `Bold confirmó el estado ${statusLabel.toLowerCase()} (${eventType || effectiveStatus}) para la referencia ${
            matchedRef || boldPaymentId || 'sin referencia'
          }.`,
      details: [
        { label: 'Estado', value: `${statusLabel} (${eventType || 'WEBHOOK'})` },
        { label: 'Valor', value: amountText },
        ...(matchedCedula && matchedCedula !== 'DONACION'
          ? [{ label: 'Cédula / Documento', value: matchedCedula }]
          : []),
        ...(matchedRef ? [{ label: 'Referencia / Orden', value: matchedRef }] : []),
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
          value: paymentMarkedPaid ? 'Sí, marcada como pagada' : 'Pendiente / No aplica',
        },
      ],
      pagePath: isDonation ? '/donaciones.html' : '/tramites.html',
      dedupeKey: webhookEventId
        ? `bold-webhook:${webhookEventId}`
        : `bold-webhook:${boldPaymentId || matchedRef}:${effectiveStatus}`,
    });
  }

  return new Response(
    JSON.stringify({
      received: true,
      eventId: webhookEventId,
      eventType: eventType || 'UNKNOWN',
      status: effectiveStatus,
      invoiceId: matchedInvoiceId,
      reference: matchedRef,
      duplicate: existingDuplicateId !== null,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
