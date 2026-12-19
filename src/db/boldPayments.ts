import { and, desc, eq, or } from 'drizzle-orm';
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
  status: 'APPROVED' | 'REJECTED' | 'VOIDED' | 'PENDING';
  boldPaymentId: string;
  boldSubject: string;
  metadataReference: string;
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
  const cleanRef = input.metadataReference.trim().slice(0, 120);
  const cleanBoldPaymentId = input.boldPaymentId.trim().slice(0, 120);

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

  // Locate matching checkout session created via /api/bold/create-link
  let matched: BoldPaymentRow | undefined;
  if (cleanRef) {
    const byLinkOrRef = await db
      .select()
      .from(boldPayments)
      .where(
        or(eq(boldPayments.paymentLinkId, cleanRef), eq(boldPayments.reference, cleanRef))
      )
      .orderBy(desc(boldPayments.createdAt))
      .limit(1);
    matched = byLinkOrRef[0];
  }

  if (!matched && cleanBoldPaymentId) {
    const byPaymentId = await db
      .select()
      .from(boldPayments)
      .where(eq(boldPayments.boldPaymentId, cleanBoldPaymentId))
      .limit(1);
    matched = byPaymentId[0];
  }

  const formattedCop =
    input.amountCop > 0
      ? `$${Math.round(input.amountCop).toLocaleString('es-CO')}`
      : '';

  if (matched) {
    const shouldResetSync =
      input.status === 'APPROVED' && matched.status !== 'APPROVED'
        ? false
        : matched.firestoreSynced;

    const updated = await db
      .update(boldPayments)
      .set({
        status: input.status,
        eventType: input.eventType.slice(0, 60),
        boldPaymentId: cleanBoldPaymentId || matched.boldPaymentId,
        boldSubject: input.boldSubject.slice(0, 80) || matched.boldSubject,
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

  // Record standalone Bold webhook payment even if initiated outside /api/bold/create-link
  const inserted = await db
    .insert(boldPayments)
    .values({
      paymentLinkId: cleanRef.startsWith('LNK_') ? cleanRef : '',
      checkoutUrl: '',
      invoiceId: '',
      storageMode: 'multi',
      cedula: '',
      reference: cleanRef || input.boldSubject.slice(0, 80) || cleanBoldPaymentId,
      concept: 'Pago recibido vía pasarela Bold',
      amountDisplay: formattedCop,
      amountCop: String(Math.max(0, Math.round(input.amountCop))),
      currency: (input.currency || 'COP').slice(0, 10),
      status: input.status,
      eventType: input.eventType.slice(0, 60),
      boldPaymentId: cleanBoldPaymentId,
      boldSubject: input.boldSubject.slice(0, 80),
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

