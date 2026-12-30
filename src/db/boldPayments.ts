import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { db } from './index.ts';
import { boldPayments } from './schema.ts';

export type BoldPaymentRow = typeof boldPayments.$inferSelect;

export interface CreateBoldSessionInput {
  paymentLinkId: string;
  checkoutUrl: string;
  invoiceId: string;
  storageMode: string;
  cedula: string;
  reference: string;
  concept: string;
  amountDisplay: string;
  amountCop: number;
  currency: string;
}

export interface UpsertBoldWebhookInput {
  webhookEventId: string;
  eventType: string;
  status: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'EXPIRED' | 'PENDING';
  boldPaymentId: string;
  boldSubject: string;
  metadataReference: string;
  candidateRefs?: string[];
  cedula?: string;
  invoiceId?: string;
  description?: string;
  paymentMethod: string;
  cardBrand: string;
  amountCop: number;
  currency: string;
  transactionDate: string;
}

export async function createBoldPaymentSession(
  input: CreateBoldSessionInput
): Promise<BoldPaymentRow> {
  const rows = await db
    .insert(boldPayments)
    .values({
      paymentLinkId: input.paymentLinkId.slice(0, 120),
      checkoutUrl: input.checkoutUrl.slice(0, 500),
      invoiceId: input.invoiceId.slice(0, 128),
      storageMode: input.storageMode === 'legacy' ? 'legacy' : 'multi',
      cedula: input.cedula.slice(0, 15),
      reference: input.reference.slice(0, 80),
      concept: input.concept.slice(0, 200),
      amountDisplay: input.amountDisplay.slice(0, 40),
      amountCop: String(Math.max(0, Math.round(input.amountCop))),
      currency: (input.currency || 'COP').slice(0, 10),
      status: 'PENDING',
      firestoreSynced: false,
    })
    .returning();
  return rows[0];
}

export async function recordBoldWebhookEvent(
  input: UpsertBoldWebhookInput
): Promise<{ row: BoldPaymentRow; duplicate: boolean }> {
  const now = new Date();
  const cleanEventId = input.webhookEventId.trim().slice(0, 120);
  const cleanEventType = input.eventType.trim().toUpperCase().slice(0, 60);
  const cleanRef = input.metadataReference.trim().slice(0, 120);
  const cleanBoldPaymentId = input.boldPaymentId.trim().slice(0, 120);
  const cleanSubject = input.boldSubject.trim().slice(0, 80);
  const cleanCedula = (input.cedula || '').trim().slice(0, 15);
  const cleanInvoiceId = (input.invoiceId || '').trim().slice(0, 128);
  const cleanDescription = (input.description || '').trim().slice(0, 200);

  // Idempotency guard: if this exact webhook event ID was already processed, return it
  if (cleanEventId) {
    const existingByEvent = await db
      .select()
      .from(boldPayments)
      .where(eq(boldPayments.webhookEventId, cleanEventId))
      .limit(1);
    if (existingByEvent[0]) {
      return { row: existingByEvent[0], duplicate: true };
    }
  }

  const allCandidates = Array.from(
    new Set(
      [
        ...(input.candidateRefs ?? []),
        cleanRef,
        cleanBoldPaymentId,
        cleanSubject,
      ]
        .map((c) => c.trim().slice(0, 120))
        .filter(Boolean)
    )
  ).slice(0, 10);

  const hasExplicitOrderCandidate = allCandidates.some(
    (c) =>
      /^ULEP-/i.test(c) ||
      /^DON-ULEP-/i.test(c) ||
      /^LNK_/i.test(c) ||
      (cleanBoldPaymentId && c === cleanBoldPaymentId)
  );

  // Two-stage lookup: match exact order/payment IDs first so different attempts for the same
  // reference never overwrite an existing APPROVED record.
  let matched: BoldPaymentRow | undefined;
  if (allCandidates.length > 0) {
    const byExactOrder = await db
      .select()
      .from(boldPayments)
      .where(
        or(
          inArray(boldPayments.paymentLinkId, allCandidates),
          inArray(boldPayments.boldPaymentId, allCandidates),
          inArray(boldPayments.boldSubject, allCandidates)
        )
      )
      .orderBy(desc(boldPayments.createdAt))
      .limit(1);
    matched = byExactOrder[0];

    if (!matched && !hasExplicitOrderCandidate) {
      const byPendingRef = await db
        .select()
        .from(boldPayments)
        .where(
          and(eq(boldPayments.status, 'PENDING'), inArray(boldPayments.reference, allCandidates))
        )
        .orderBy(desc(boldPayments.createdAt))
        .limit(1);
      matched = byPendingRef[0];
    }
  }

  const formattedCop =
    input.amountCop > 0
      ? `$${Math.round(input.amountCop).toLocaleString('es-CO')}`
      : '';

  if (matched) {
    const existingUpper = String(matched.status || '').toUpperCase();
    const isProtectedDowngrade =
      existingUpper === 'APPROVED' && input.status !== 'APPROVED' && input.status !== 'VOIDED';
    // Per Bold Webhook docs, VOID_REJECTED means an attempted void failed; keep the prior sale status.
    // Also never downgrade an APPROVED payment to PENDING/REJECTED/EXPIRED from out-of-order events.
    const nextStatus =
      cleanEventType === 'VOID_REJECTED' || isProtectedDowngrade ? matched.status : input.status;
    const shouldResetSync =
      nextStatus === 'APPROVED' && matched.status !== 'APPROVED'
        ? false
        : matched.firestoreSynced;

    const updated = await db
      .update(boldPayments)
      .set({
        status: nextStatus,
        eventType: cleanEventType || matched.eventType,
        invoiceId: matched.invoiceId || cleanInvoiceId,
        cedula: matched.cedula || cleanCedula,
        reference: matched.reference || cleanRef || cleanSubject || cleanBoldPaymentId,
        concept: matched.concept || cleanDescription || 'Pago recibido vía Webhook Bold',
        boldPaymentId: cleanBoldPaymentId || matched.boldPaymentId,
        boldSubject: cleanSubject || matched.boldSubject,
        paymentMethod: input.paymentMethod.slice(0, 60) || matched.paymentMethod,
        cardBrand: input.cardBrand.slice(0, 60) || matched.cardBrand,
        amountCop:
          input.amountCop > 0 ? String(Math.round(input.amountCop)) : matched.amountCop,
        amountDisplay: matched.amountDisplay || formattedCop,
        currency: (input.currency || matched.currency || 'COP').slice(0, 10),
        webhookEventId: cleanEventId || matched.webhookEventId,
        transactionDate: input.transactionDate.slice(0, 80) || matched.transactionDate,
        firestoreSynced: shouldResetSync,
        updatedAt: now,
      })
      .where(eq(boldPayments.id, matched.id))
      .returning();
    return { row: updated[0], duplicate: false };
  }

  const primaryLinkId =
    allCandidates.find(
      (c) => c.startsWith('LNK_') || c.startsWith('ULEP-') || c.startsWith('DON-ULEP-')
    ) || '';

  // Record standalone Bold webhook payment even if initiated outside /api/bold/create-link
  const inserted = await db
    .insert(boldPayments)
    .values({
      paymentLinkId: primaryLinkId.slice(0, 120),
      checkoutUrl: '',
      invoiceId: cleanInvoiceId,
      storageMode: 'multi',
      cedula: cleanCedula,
      reference: (cleanRef || cleanSubject || cleanBoldPaymentId).slice(0, 80),
      concept: cleanDescription || 'Pago recibido vía Webhook Bold',
      amountDisplay: formattedCop,
      amountCop: String(Math.max(0, Math.round(input.amountCop))),
      currency: (input.currency || 'COP').slice(0, 10),
      status: input.status,
      eventType: cleanEventType || 'UNKNOWN',
      boldPaymentId: cleanBoldPaymentId,
      boldSubject: cleanSubject,
      paymentMethod: input.paymentMethod.slice(0, 60),
      cardBrand: input.cardBrand.slice(0, 60),
      webhookEventId: cleanEventId,
      transactionDate: input.transactionDate.slice(0, 80),
      firestoreSynced: false,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { row: inserted[0], duplicate: false };
}

export async function listAllBoldPayments(limitCount = 300): Promise<BoldPaymentRow[]> {
  const safeLimit = Math.min(Math.max(1, limitCount), 500);
  return db
    .select()
    .from(boldPayments)
    .orderBy(desc(boldPayments.updatedAt), desc(boldPayments.id))
    .limit(safeLimit);
}

export async function listApprovedBoldPaymentsByCedula(
  cedula: string
): Promise<BoldPaymentRow[]> {
  return db
    .select()
    .from(boldPayments)
    .where(and(eq(boldPayments.cedula, cedula), eq(boldPayments.status, 'APPROVED')))
    .orderBy(desc(boldPayments.updatedAt));
}

export async function listBoldPaymentsByCedula(
  cedula: string,
  limitCount = 50
): Promise<BoldPaymentRow[]> {
  const safeLimit = Math.min(Math.max(1, limitCount), 200);
  return db
    .select()
    .from(boldPayments)
    .where(eq(boldPayments.cedula, cedula))
    .orderBy(desc(boldPayments.updatedAt), desc(boldPayments.id))
    .limit(safeLimit);
}

export async function markBoldPaymentFirestoreSynced(
  id: number
): Promise<BoldPaymentRow | null> {
  const rows = await db
    .update(boldPayments)
    .set({
      firestoreSynced: true,
      updatedAt: new Date(),
    })
    .where(eq(boldPayments.id, id))
    .returning();
  return rows[0] ?? null;
}

export async function findBoldPaymentByTransactionId(
  identifier: string
): Promise<BoldPaymentRow | null> {
  const cleanId = identifier.trim().slice(0, 120);
  if (!cleanId) return null;
  const rows = await db
    .select()
    .from(boldPayments)
    .where(
      or(
        eq(boldPayments.paymentLinkId, cleanId),
        eq(boldPayments.boldPaymentId, cleanId),
        eq(boldPayments.boldSubject, cleanId),
        eq(boldPayments.reference, cleanId)
      )
    )
    .orderBy(desc(boldPayments.updatedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteBoldPaymentsByIds(ids: number[]): Promise<BoldPaymentRow[]> {
  const safeIds = Array.from(
    new Set(ids.filter((id) => Number.isInteger(id) && id > 0))
  ).slice(0, 300);
  if (safeIds.length === 0) return [];
  return db
    .delete(boldPayments)
    .where(inArray(boldPayments.id, safeIds))
    .returning();
}


