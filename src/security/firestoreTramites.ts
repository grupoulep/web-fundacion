import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseAdminUser,
  OperationType,
} from './firebase';
import {
  clampCopAmount,
  clampPercent,
  DEFAULT_BILLING_SETTINGS,
  sanitizeBoldPublicApiKey,
  sanitizeRoundingStep,
  type BillingSettings,
  type RoundingStepCop,
} from '../utils/billingCalc';

export type { BillingSettings, RoundingStepCop };
export const BILLING_SETTINGS_COLLECTION = 'billing_settings';
export const BILLING_SETTINGS_DOC_ID = 'global';
export const PAYMENTS_MASTER_COLLECTION = 'payments';
export const PAYMENTS_COLLECTION = 'payment_queries';
export const PAYMENT_QUERY_ITEMS_SUBCOLLECTION = 'items';
export const PAZ_Y_SALVOS_COLLECTION = 'paz_y_salvos';
export const PAZ_Y_SALVO_QUERIES_COLLECTION = 'paz_y_salvo_queries';
export const PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION = 'items';

export const CEDULA_REGEX = /^[0-9]{5,15}$/;
export const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const HTTPS_URL_REGEX = /^https:\/\/.+/;

export const VALID_DOCUMENT_TYPES = ['CC', 'TI', 'CE', 'NIT', 'PAS'] as const;
export type DocumentType = (typeof VALID_DOCUMENT_TYPES)[number];

export function sanitizeDocumentType(raw: unknown): DocumentType {
  const upper = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if ((VALID_DOCUMENT_TYPES as readonly string[]).includes(upper)) {
    return upper as DocumentType;
  }
  return 'CC';
}

export function formatDocumentTypeLabel(docType?: DocumentType | string): string {
  switch ((docType || 'CC').toUpperCase()) {
    case 'TI':
      return 'T.I.';
    case 'CE':
      return 'C.E.';
    case 'NIT':
      return 'NIT';
    case 'PAS':
      return 'Pasaporte';
    default:
      return 'C.C.';
  }
}

export type PaymentStorageMode = 'multi' | 'legacy';

export interface PaymentRecord {
  id: string;
  storageMode: PaymentStorageMode;
  documentType?: DocumentType;
  cedula: string;
  holderName?: string;
  holderEmail?: string;
  holderPhone?: string;
  city?: string;
  category?: string;
  billingPeriod?: string;
  discountCop?: number;
  paymentMethodManual?: string;
  internalNotes?: string;
  reference: string;
  amount: string;
  concept: string;
  isPaid: boolean;
  hasDueDate: boolean;
  dueDate: string;
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentInput {
  documentType?: DocumentType;
  cedula: string;
  holderName?: string;
  holderEmail?: string;
  holderPhone?: string;
  city?: string;
  category?: string;
  billingPeriod?: string;
  discountCop?: number;
  paymentMethodManual?: string;
  internalNotes?: string;
  reference: string;
  amount: string;
  concept: string;
  isPaid: boolean;
  hasDueDate: boolean;
  dueDate: string;
}

export interface PazYSalvoRecord {
  id: string;
  cedula: string;
  registrationNumber: string;
  name: string;
  description: string;
  downloadUrl: string;
  isPublished: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

function mapTimestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

function mapDocToPayment(
  docId: string,
  data: Record<string, unknown>,
  storageMode: PaymentStorageMode
): PaymentRecord {
  return {
    id: storageMode === 'legacy' ? `legacy_${docId}` : docId,
    storageMode,
    documentType: sanitizeDocumentType(data.documentType),
    cedula: String(data.cedula ?? (storageMode === 'legacy' ? docId : '')),
    holderName: typeof data.holderName === 'string' ? data.holderName : '',
    holderEmail: typeof data.holderEmail === 'string' ? data.holderEmail : '',
    holderPhone: typeof data.holderPhone === 'string' ? data.holderPhone : '',
    city: typeof data.city === 'string' ? data.city : '',
    category: typeof data.category === 'string' ? data.category : '',
    billingPeriod: typeof data.billingPeriod === 'string' ? data.billingPeriod : '',
    discountCop: clampCopAmount(data.discountCop),
    paymentMethodManual:
      typeof data.paymentMethodManual === 'string' ? data.paymentMethodManual : '',
    internalNotes: typeof data.internalNotes === 'string' ? data.internalNotes : '',
    reference: String(data.reference ?? ''),
    amount: String(data.amount ?? ''),
    concept: String(data.concept ?? ''),
    isPaid: Boolean(data.isPaid),
    hasDueDate: Boolean(data.hasDueDate),
    dueDate: String(data.dueDate ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: mapTimestampToIso(data.createdAt),
    updatedAt: mapTimestampToIso(data.updatedAt),
  };
}

function mapDocToPazYSalvo(id: string, data: Record<string, unknown>): PazYSalvoRecord {
  return {
    id,
    cedula: String(data.cedula ?? ''),
    registrationNumber: String(data.registrationNumber ?? ''),
    name: String(data.name ?? ''),
    description: String(data.description ?? ''),
    downloadUrl: String(data.downloadUrl ?? ''),
    isPublished: Boolean(data.isPublished),
    createdBy: String(data.createdBy ?? ''),
    createdAt: mapTimestampToIso(data.createdAt),
    updatedAt: mapTimestampToIso(data.updatedAt),
  };
}

function requireVerifiedAdminUid(): string {
  const user = auth.currentUser;
  if (!user || !isFirebaseAdminUser(user)) {
    throw new Error('Debes conectar la cuenta administradora de Google para operar en Firestore.');
  }
  return user.uid.slice(0, 128);
}

function sanitizePaymentInput(input: PaymentInput) {
  const documentType = sanitizeDocumentType(input.documentType);
  const cleanCedula = input.cedula.replace(/\D/g, '');
  const holderName = (input.holderName ?? '').trim().slice(0, 140);
  const holderEmail = (input.holderEmail ?? '').trim().slice(0, 160);
  const holderPhone = (input.holderPhone ?? '').trim().slice(0, 40);
  const city = (input.city ?? '').trim().slice(0, 80);
  const category = (input.category ?? '').trim().slice(0, 80);
  const billingPeriod = (input.billingPeriod ?? '').trim().slice(0, 60);
  const discountCop = clampCopAmount(input.discountCop ?? 0);
  const paymentMethodManual = (input.paymentMethodManual ?? '').trim().slice(0, 60);
  const internalNotes = (input.internalNotes ?? '').trim().slice(0, 400);
  const cleanRef = input.reference.trim().slice(0, 60);
  const cleanAmount = input.amount.trim().slice(0, 40);
  const cleanConcept = input.concept.trim().slice(0, 160);
  const hasDueDate = Boolean(input.hasDueDate);
  const cleanDueDate = hasDueDate ? input.dueDate.trim().slice(0, 20) : '';

  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }
  if (!cleanRef) {
    throw new Error('Ingresa el número de referencia del pago.');
  }
  if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
    throw new Error('Selecciona una fecha límite válida o marca la opción "Sin fecha límite".');
  }

  return {
    documentType,
    cleanCedula,
    holderName,
    holderEmail,
    holderPhone,
    city,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    internalNotes,
    cleanRef,
    cleanAmount,
    cleanConcept,
    isPaid: Boolean(input.isPaid),
    hasDueDate,
    cleanDueDate,
  };
}

/**
 * PUBLIC: Exact-cedula multi-invoice payment lookup directly from Firestore.
 * Queries /payment_queries/{cedula}/items AND legacy /payment_queries/{cedula}
 * without exposing a public global directory.
 */
export async function getPublicPaymentsByCedulaFromFirestore(
  rawCedula: string
): Promise<PaymentRecord[]> {
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }

  const itemsPath = `${PAYMENTS_COLLECTION}/${cleanCedula}/${PAYMENT_QUERY_ITEMS_SUBCOLLECTION}`;
  const legacyPath = `${PAYMENTS_COLLECTION}/${cleanCedula}`;

  try {
    const itemsCol = collection(
      db,
      PAYMENTS_COLLECTION,
      cleanCedula,
      PAYMENT_QUERY_ITEMS_SUBCOLLECTION
    );
    const itemsQuery = query(itemsCol, where('cedula', '==', cleanCedula));

    const [itemsSnap, legacySnap] = await Promise.all([
      getDocs(itemsQuery),
      getDoc(doc(db, PAYMENTS_COLLECTION, cleanCedula)),
    ]);

    const records: PaymentRecord[] = itemsSnap.docs.map((docSnap) =>
      mapDocToPayment(docSnap.id, docSnap.data() as Record<string, unknown>, 'multi')
    );

    if (legacySnap.exists()) {
      records.push(
        mapDocToPayment(legacySnap.id, legacySnap.data() as Record<string, unknown>, 'legacy')
      );
    }

    return records.sort((a, b) => {
      if (a.isPaid !== b.isPaid) {
        return a.isPaid ? 1 : -1;
      }
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${itemsPath} | ${legacyPath}`);
  }
}

/**
 * PUBLIC: Backwards-compatible wrapper returning the first matching invoice for a cedula.
 */
export async function getPublicPaymentByCedulaFromFirestore(
  rawCedula: string
): Promise<PaymentRecord | null> {
  const list = await getPublicPaymentsByCedulaFromFirestore(rawCedula);
  return list[0] ?? null;
}

/**
 * PUBLIC: Exact-cedula Paz y Salvo lookup directly from Firestore
 * /paz_y_salvo_queries/{cedula}/items. Supports 1 or more certificates per cedula
 * without exposing a public global directory.
 */
export async function getPublicPazYSalvosByCedulaFromFirestore(
  rawCedula: string
): Promise<PazYSalvoRecord[]> {
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }

  const path = `${PAZ_Y_SALVO_QUERIES_COLLECTION}/${cleanCedula}/${PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION}`;
  try {
    const itemsCol = collection(
      db,
      PAZ_Y_SALVO_QUERIES_COLLECTION,
      cleanCedula,
      PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION
    );
    const q = query(
      itemsCol,
      where('isPublished', '==', true),
      where('cedula', '==', cleanCedula)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map((docSnap) => mapDocToPazYSalvo(docSnap.id, docSnap.data() as Record<string, unknown>))
      .sort((a, b) => {
        const ta = new Date(a.createdAt || 0).getTime();
        const tb = new Date(b.createdAt || 0).getTime();
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * ADMIN: Real-time listener for all payment records across both /payments
 * (multi-invoice master catalog) and legacy /payment_queries.
 */
export function subscribeAdminPayments(
  onData: (items: PaymentRecord[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    onData([]);
    return () => undefined;
  }

  let multiItems: PaymentRecord[] = [];
  let legacyItems: PaymentRecord[] = [];

  const emitCombined = () => {
    const combined = [...multiItems, ...legacyItems].sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });
    onData(combined);
  };

  const unsubMaster = onSnapshot(
    collection(db, PAYMENTS_MASTER_COLLECTION),
    (snapshot) => {
      multiItems = snapshot.docs.map((docSnap) =>
        mapDocToPayment(docSnap.id, docSnap.data() as Record<string, unknown>, 'multi')
      );
      emitCombined();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PAYMENTS_MASTER_COLLECTION);
      } catch {
        onError?.('No se pudieron cargar las facturas de pagos desde Firestore.');
      }
    }
  );

  const unsubLegacy = onSnapshot(
    collection(db, PAYMENTS_COLLECTION),
    (snapshot) => {
      legacyItems = snapshot.docs.map((docSnap) =>
        mapDocToPayment(docSnap.id, docSnap.data() as Record<string, unknown>, 'legacy')
      );
      emitCombined();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PAYMENTS_COLLECTION);
      } catch {
        onError?.('No se pudieron cargar los pagos desde Firestore.');
      }
    }
  );

  return () => {
    unsubMaster();
    unsubLegacy();
  };
}

/**
 * ADMIN: Create a new invoice atomically in both /payments/{id}
 * and /payment_queries/{cedula}/items/{id}. Supports multiple invoices per cedula.
 */
export async function createPaymentInFirestore(input: PaymentInput): Promise<PaymentRecord> {
  const uid = requireVerifiedAdminUid();
  const {
    documentType,
    cleanCedula,
    holderName,
    holderEmail,
    holderPhone,
    city,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    internalNotes,
    cleanRef,
    cleanAmount,
    cleanConcept,
    isPaid,
    hasDueDate,
    cleanDueDate,
  } = sanitizePaymentInput(input);

  const masterRef = doc(collection(db, PAYMENTS_MASTER_COLLECTION));
  const queryRef = doc(
    db,
    PAYMENTS_COLLECTION,
    cleanCedula,
    PAYMENT_QUERY_ITEMS_SUBCOLLECTION,
    masterRef.id
  );
  const path = `${PAYMENTS_MASTER_COLLECTION}/${masterRef.id}`;

  const publicPayload = {
    documentType,
    cedula: cleanCedula,
    holderName,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    reference: cleanRef,
    amount: cleanAmount,
    concept: cleanConcept,
    isPaid,
    hasDueDate,
    dueDate: cleanDueDate,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const masterPayload = {
    ...publicPayload,
    holderEmail,
    holderPhone,
    city,
    internalNotes,
  };

  try {
    const batch = writeBatch(db);
    batch.set(masterRef, masterPayload);
    batch.set(queryRef, publicPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id: masterRef.id,
    storageMode: 'multi',
    documentType,
    cedula: cleanCedula,
    holderName,
    holderEmail,
    holderPhone,
    city,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    internalNotes,
    reference: cleanRef,
    amount: cleanAmount,
    concept: cleanConcept,
    isPaid,
    hasDueDate,
    dueDate: cleanDueDate,
    updatedBy: uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * ADMIN: Update an existing invoice (either multi-invoice or legacy single-doc).
 */
export async function updatePaymentInFirestore(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>,
  input: PaymentInput
): Promise<PaymentRecord> {
  const uid = requireVerifiedAdminUid();
  const {
    documentType,
    cleanCedula,
    holderName,
    holderEmail,
    holderPhone,
    city,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    internalNotes,
    cleanRef,
    cleanAmount,
    cleanConcept,
    isPaid,
    hasDueDate,
    cleanDueDate,
  } = sanitizePaymentInput({ ...input, cedula: target.cedula });

  const publicUpdatePayload = {
    documentType,
    holderName,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    reference: cleanRef,
    amount: cleanAmount,
    concept: cleanConcept,
    isPaid,
    hasDueDate,
    dueDate: cleanDueDate,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  const masterUpdatePayload = {
    ...publicUpdatePayload,
    holderEmail,
    holderPhone,
    city,
    internalNotes,
  };

  if (target.storageMode === 'legacy') {
    const path = `${PAYMENTS_COLLECTION}/${cleanCedula}`;
    try {
      await updateDoc(doc(db, PAYMENTS_COLLECTION, cleanCedula), publicUpdatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    const path = `${PAYMENTS_MASTER_COLLECTION}/${target.id}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, PAYMENTS_MASTER_COLLECTION, target.id), masterUpdatePayload);
      batch.update(
        doc(db, PAYMENTS_COLLECTION, cleanCedula, PAYMENT_QUERY_ITEMS_SUBCOLLECTION, target.id),
        publicUpdatePayload
      );
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return {
    id: target.id,
    storageMode: target.storageMode,
    documentType,
    cedula: cleanCedula,
    holderName,
    holderEmail,
    holderPhone,
    city,
    category,
    billingPeriod,
    discountCop,
    paymentMethodManual,
    internalNotes,
    reference: cleanRef,
    amount: cleanAmount,
    concept: cleanConcept,
    isPaid,
    hasDueDate,
    dueDate: cleanDueDate,
    updatedBy: uid,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * ADMIN: Toggle paid status on an existing payment record in Firestore.
 */
export async function togglePaymentPaidInFirestore(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>,
  nextIsPaid: boolean
): Promise<void> {
  const uid = requireVerifiedAdminUid();
  const cleanCedula = target.cedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Cédula inválida.');
  }

  const patch = {
    isPaid: Boolean(nextIsPaid),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  if (target.storageMode === 'legacy') {
    const path = `${PAYMENTS_COLLECTION}/${cleanCedula}`;
    try {
      await updateDoc(doc(db, PAYMENTS_COLLECTION, cleanCedula), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  const path = `${PAYMENTS_MASTER_COLLECTION}/${target.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, PAYMENTS_MASTER_COLLECTION, target.id), patch);
    batch.update(
      doc(db, PAYMENTS_COLLECTION, cleanCedula, PAYMENT_QUERY_ITEMS_SUBCOLLECTION, target.id),
      patch
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * ADMIN: Delete a payment record from Firestore (supports both multi-invoice and legacy records).
 */
export async function deletePaymentInFirestore(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>
): Promise<void> {
  requireVerifiedAdminUid();
  const cleanCedula = target.cedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Cédula inválida.');
  }

  if (target.storageMode === 'legacy') {
    const path = `${PAYMENTS_COLLECTION}/${cleanCedula}`;
    try {
      await deleteDoc(doc(db, PAYMENTS_COLLECTION, cleanCedula));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }

  const path = `${PAYMENTS_MASTER_COLLECTION}/${target.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, PAYMENTS_MASTER_COLLECTION, target.id));
    batch.delete(
      doc(db, PAYMENTS_COLLECTION, cleanCedula, PAYMENT_QUERY_ITEMS_SUBCOLLECTION, target.id)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * ADMIN: Bulk delete multiple payment records from Firestore in safe atomic batches
 * (max 200 records = 400 ops per writeBatch, safely under Firestore's 500-op limit).
 */
export async function deletePaymentsBatchInFirestore(
  targets: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>[]
): Promise<number> {
  requireVerifiedAdminUid();
  if (!Array.isArray(targets) || targets.length === 0) return 0;

  const CHUNK_SIZE = 200;
  let deletedCount = 0;

  for (let start = 0; start < targets.length; start += CHUNK_SIZE) {
    const chunk = targets.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);
    let opsInBatch = 0;

    for (const target of chunk) {
      const cleanCedula = target.cedula.replace(/\D/g, '');
      if (!CEDULA_REGEX.test(cleanCedula)) continue;

      if (target.storageMode === 'legacy') {
        batch.delete(doc(db, PAYMENTS_COLLECTION, cleanCedula));
        opsInBatch += 1;
      } else {
        batch.delete(doc(db, PAYMENTS_MASTER_COLLECTION, target.id));
        batch.delete(
          doc(db, PAYMENTS_COLLECTION, cleanCedula, PAYMENT_QUERY_ITEMS_SUBCOLLECTION, target.id)
        );
        opsInBatch += 1;
      }
    }

    if (opsInBatch > 0) {
      try {
        await batch.commit();
        deletedCount += opsInBatch;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `${PAYMENTS_MASTER_COLLECTION}/bulk`);
      }
    }
  }

  return deletedCount;
}

/**
 * ADMIN: Real-time listener for all Paz y Salvo documents in Firestore /paz_y_salvos.
 */
export function subscribeAdminPazYSalvos(
  onData: (items: PazYSalvoRecord[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    collection(db, PAZ_Y_SALVOS_COLLECTION),
    (snapshot) => {
      const items = snapshot.docs
        .map((docSnap) => mapDocToPazYSalvo(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => {
          const ta = new Date(a.createdAt || 0).getTime();
          const tb = new Date(b.createdAt || 0).getTime();
          return tb - ta;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PAZ_Y_SALVOS_COLLECTION);
      } catch {
        onError?.('No se pudieron cargar los registros de Paz y Salvo desde Firestore.');
      }
    }
  );
}

/**
 * ADMIN: Create a new Paz y Salvo document atomically in both /paz_y_salvos/{id}
 * and the exact-cedula lookup index /paz_y_salvo_queries/{cedula}/items/{id}.
 */
export async function createPazYSalvoInFirestore(input: {
  cedula: string;
  registrationNumber: string;
  name: string;
  description: string;
  downloadUrl: string;
}): Promise<PazYSalvoRecord> {
  const uid = requireVerifiedAdminUid();
  const cleanCedula = input.cedula.replace(/\D/g, '');
  const registrationNumber = input.registrationNumber.trim().slice(0, 60);
  const name = input.name.trim().slice(0, 140);
  const description = input.description.trim().slice(0, 500);
  const downloadUrl = input.downloadUrl.trim().slice(0, 500);

  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }
  if (!registrationNumber) {
    throw new Error('Ingresa el número de registro del Paz y Salvo.');
  }
  if (!name) {
    throw new Error('Ingresa el nombre del Paz y Salvo.');
  }
  if (!HTTPS_URL_REGEX.test(downloadUrl)) {
    throw new Error('Ingresa un link de descarga válido que inicie con https://');
  }

  const masterRef = doc(collection(db, PAZ_Y_SALVOS_COLLECTION));
  const queryRef = doc(
    db,
    PAZ_Y_SALVO_QUERIES_COLLECTION,
    cleanCedula,
    PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION,
    masterRef.id
  );
  const path = `${PAZ_Y_SALVOS_COLLECTION}/${masterRef.id}`;

  const payload = {
    cedula: cleanCedula,
    registrationNumber,
    name,
    description,
    downloadUrl,
    isPublished: true,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(masterRef, payload);
    batch.set(queryRef, payload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id: masterRef.id,
    cedula: cleanCedula,
    registrationNumber,
    name,
    description,
    downloadUrl,
    isPublished: true,
    createdBy: uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * ADMIN: Update an existing Paz y Salvo document atomically in both /paz_y_salvos/{id}
 * and /paz_y_salvo_queries/{cedula}/items/{id} (including moving between cedulas or
 * migrating legacy records that previously lacked a cedula).
 */
export async function updatePazYSalvoInFirestore(
  id: string,
  input: {
    cedula: string;
    registrationNumber: string;
    name: string;
    description: string;
    downloadUrl: string;
  },
  previousCedula?: string
): Promise<PazYSalvoRecord> {
  const uid = requireVerifiedAdminUid();
  const cleanCedula = input.cedula.replace(/\D/g, '');
  const cleanPrevCedula = (previousCedula ?? '').replace(/\D/g, '');
  const registrationNumber = input.registrationNumber.trim().slice(0, 60);
  const name = input.name.trim().slice(0, 140);
  const description = input.description.trim().slice(0, 500);
  const downloadUrl = input.downloadUrl.trim().slice(0, 500);

  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }
  if (!registrationNumber || !name || !HTTPS_URL_REGEX.test(downloadUrl)) {
    throw new Error('Verifica el número de registro, el nombre y el enlace seguro (https://).');
  }

  const masterRef = doc(db, PAZ_Y_SALVOS_COLLECTION, id);
  const newQueryRef = doc(
    db,
    PAZ_Y_SALVO_QUERIES_COLLECTION,
    cleanCedula,
    PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION,
    id
  );
  const path = `${PAZ_Y_SALVOS_COLLECTION}/${id}`;

  let newQueryExists = false;
  try {
    const newQuerySnap = await getDoc(newQueryRef);
    newQueryExists = newQuerySnap.exists();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `${PAZ_Y_SALVO_QUERIES_COLLECTION}/${cleanCedula}/${PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION}/${id}`
    );
  }

  try {
    const batch = writeBatch(db);
    batch.update(masterRef, {
      cedula: cleanCedula,
      registrationNumber,
      name,
      description,
      downloadUrl,
      isPublished: true,
      updatedAt: serverTimestamp(),
    });

    if (
      cleanPrevCedula &&
      CEDULA_REGEX.test(cleanPrevCedula) &&
      cleanPrevCedula !== cleanCedula
    ) {
      const oldQueryRef = doc(
        db,
        PAZ_Y_SALVO_QUERIES_COLLECTION,
        cleanPrevCedula,
        PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION,
        id
      );
      batch.delete(oldQueryRef);
    }

    if (newQueryExists && cleanPrevCedula === cleanCedula) {
      batch.update(newQueryRef, {
        registrationNumber,
        name,
        description,
        downloadUrl,
        isPublished: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(newQueryRef, {
        cedula: cleanCedula,
        registrationNumber,
        name,
        description,
        downloadUrl,
        isPublished: true,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    id,
    cedula: cleanCedula,
    registrationNumber,
    name,
    description,
    downloadUrl,
    isPublished: true,
    createdBy: uid,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * ADMIN: Delete a Paz y Salvo document atomically from both /paz_y_salvos/{id}
 * and /paz_y_salvo_queries/{cedula}/items/{id}.
 */
export async function deletePazYSalvoInFirestore(id: string, cedula?: string): Promise<void> {
  requireVerifiedAdminUid();
  const cleanCedula = (cedula ?? '').replace(/\D/g, '');
  const path = `${PAZ_Y_SALVOS_COLLECTION}/${id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, PAZ_Y_SALVOS_COLLECTION, id));
    if (cleanCedula && CEDULA_REGEX.test(cleanCedula)) {
      batch.delete(
        doc(
          db,
          PAZ_Y_SALVO_QUERIES_COLLECTION,
          cleanCedula,
          PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION,
          id
        )
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * ADMIN: Bulk delete multiple Paz y Salvo certificates from Firestore in safe atomic batches
 * (max 200 records = max 400 ops per writeBatch, safely under Firestore's 500-op limit).
 */
export async function deletePazYSalvosBatchInFirestore(
  targets: Pick<PazYSalvoRecord, 'id' | 'cedula'>[]
): Promise<number> {
  requireVerifiedAdminUid();
  if (!Array.isArray(targets) || targets.length === 0) return 0;

  const CHUNK_SIZE = 200;
  let deletedCount = 0;

  for (let start = 0; start < targets.length; start += CHUNK_SIZE) {
    const chunk = targets.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);
    let itemsInBatch = 0;

    for (const target of chunk) {
      if (!target.id) continue;
      batch.delete(doc(db, PAZ_Y_SALVOS_COLLECTION, target.id));
      const cleanCedula = (target.cedula ?? '').replace(/\D/g, '');
      if (cleanCedula && CEDULA_REGEX.test(cleanCedula)) {
        batch.delete(
          doc(
            db,
            PAZ_Y_SALVO_QUERIES_COLLECTION,
            cleanCedula,
            PAZ_Y_SALVO_QUERY_ITEMS_SUBCOLLECTION,
            target.id
          )
        );
      }
      itemsInBatch += 1;
    }

    if (itemsInBatch > 0) {
      try {
        await batch.commit();
        deletedCount += itemsInBatch;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `${PAZ_Y_SALVOS_COLLECTION}/bulk`);
      }
    }
  }

  return deletedCount;
}

export interface BillingSettingsInput {
  taxLabel: string;
  taxPercent: number;
  taxFixedCop: number;
  secondaryTaxLabel?: string;
  secondaryTaxPercent?: number;
  secondaryTaxFixedCop?: number;
  taxRegime?: string;
  lateFeePercent?: number;
  lateFeeFixedCop?: number;
  roundingStepCop?: RoundingStepCop;
  boldFeeLabel?: string;
  boldPercent: number;
  boldFixedCop: number;
  boldPassFeeToPayer?: boolean;
  boldMinAmountCop?: number;
  boldAllowedMethods?: string;
  invoicePrefix?: string;
  invoiceFooterNote?: string;
  showBreakdownOnPdf?: boolean;
  boldPublicApiKey?: string;
}

function normalizeBillingSettingsDoc(data: Record<string, unknown> | undefined): BillingSettings {
  if (!data) return { ...DEFAULT_BILLING_SETTINGS };
  const rawLabel = typeof data.taxLabel === 'string' ? data.taxLabel.trim().slice(0, 40) : '';
  const rawSecLabel =
    typeof data.secondaryTaxLabel === 'string' ? data.secondaryTaxLabel.trim().slice(0, 40) : '';
  const rawRegime =
    typeof data.taxRegime === 'string' ? data.taxRegime.trim().slice(0, 120) : '';
  const rawBoldLabel =
    typeof data.boldFeeLabel === 'string' ? data.boldFeeLabel.trim().slice(0, 50) : '';
  const rawAllowedMethods =
    typeof data.boldAllowedMethods === 'string'
      ? data.boldAllowedMethods.trim().slice(0, 140)
      : '';
  const rawPrefix =
    typeof data.invoicePrefix === 'string' ? data.invoicePrefix.trim().slice(0, 20) : '';
  const rawFooterNote =
    typeof data.invoiceFooterNote === 'string' ? data.invoiceFooterNote.trim().slice(0, 240) : '';

  return {
    taxLabel: rawLabel || DEFAULT_BILLING_SETTINGS.taxLabel,
    taxPercent: clampPercent(data.taxPercent),
    taxFixedCop: clampCopAmount(data.taxFixedCop),
    secondaryTaxLabel: rawSecLabel,
    secondaryTaxPercent: clampPercent(data.secondaryTaxPercent),
    secondaryTaxFixedCop: clampCopAmount(data.secondaryTaxFixedCop),
    taxRegime: rawRegime || DEFAULT_BILLING_SETTINGS.taxRegime,
    lateFeePercent: clampPercent(data.lateFeePercent),
    lateFeeFixedCop: clampCopAmount(data.lateFeeFixedCop),
    roundingStepCop: sanitizeRoundingStep(data.roundingStepCop),
    boldFeeLabel: rawBoldLabel || DEFAULT_BILLING_SETTINGS.boldFeeLabel,
    boldPercent: clampPercent(data.boldPercent),
    boldFixedCop: clampCopAmount(data.boldFixedCop),
    boldPassFeeToPayer: data.boldPassFeeToPayer !== false,
    boldMinAmountCop:
      typeof data.boldMinAmountCop === 'number'
        ? clampCopAmount(data.boldMinAmountCop)
        : DEFAULT_BILLING_SETTINGS.boldMinAmountCop,
    boldAllowedMethods: rawAllowedMethods || DEFAULT_BILLING_SETTINGS.boldAllowedMethods,
    invoicePrefix: rawPrefix || DEFAULT_BILLING_SETTINGS.invoicePrefix,
    invoiceFooterNote: rawFooterNote,
    showBreakdownOnPdf: data.showBreakdownOnPdf !== false,
    applyToUnpaidOnly: data.applyToUnpaidOnly !== false,
    boldPublicApiKey: sanitizeBoldPublicApiKey(data.boldPublicApiKey),
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
    updatedAt:
      data.updatedAt instanceof Timestamp
        ? data.updatedAt.toDate().toISOString()
        : typeof data.updatedAt === 'string'
          ? data.updatedAt
          : undefined,
  };
}

/**
 * PUBLIC / ADMIN: Read global tax & Bold fee configuration from /billing_settings/global.
 */
export async function getBillingSettingsFromFirestore(): Promise<BillingSettings> {
  const path = `${BILLING_SETTINGS_COLLECTION}/${BILLING_SETTINGS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, BILLING_SETTINGS_COLLECTION, BILLING_SETTINGS_DOC_ID));
    if (!snap.exists()) return { ...DEFAULT_BILLING_SETTINGS };
    return normalizeBillingSettingsDoc(snap.data() as Record<string, unknown>);
  } catch (error) {
    // Fallback gracefully to zero charges if rules or doc are not yet initialized
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'permission-denied' || code === 'not-found') {
      return { ...DEFAULT_BILLING_SETTINGS };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * ADMIN: Subscribe to live updates of /billing_settings/global.
 */
export function subscribeBillingSettings(
  onData: (settings: BillingSettings) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, BILLING_SETTINGS_COLLECTION, BILLING_SETTINGS_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_BILLING_SETTINGS });
        return;
      }
      onData(normalizeBillingSettingsDoc(snap.data() as Record<string, unknown>));
    },
    (error) => {
      onError?.(error);
    }
  );
}

/**
 * ADMIN: Persist global tax and Bold fee settings to /billing_settings/global.
 * Always applies dynamically to unpaid invoices only (paid invoices stay frozen).
 */
export async function saveBillingSettingsInFirestore(
  input: BillingSettingsInput
): Promise<BillingSettings> {
  const uid = requireVerifiedAdminUid();
  const path = `${BILLING_SETTINGS_COLLECTION}/${BILLING_SETTINGS_DOC_ID}`;
  const cleanLabel = input.taxLabel.trim().slice(0, 40) || 'Impuesto';
  const taxPercent = clampPercent(input.taxPercent);
  const taxFixedCop = clampCopAmount(input.taxFixedCop);
  const secondaryTaxLabel = (input.secondaryTaxLabel ?? '').trim().slice(0, 40);
  const secondaryTaxPercent = clampPercent(input.secondaryTaxPercent ?? 0);
  const secondaryTaxFixedCop = clampCopAmount(input.secondaryTaxFixedCop ?? 0);
  const taxRegime =
    (input.taxRegime ?? '').trim().slice(0, 120) || DEFAULT_BILLING_SETTINGS.taxRegime || 'Entidad Sin Ánimo de Lucro';
  const lateFeePercent = clampPercent(input.lateFeePercent ?? 0);
  const lateFeeFixedCop = clampCopAmount(input.lateFeeFixedCop ?? 0);
  const roundingStepCop = sanitizeRoundingStep(input.roundingStepCop ?? 0);
  const boldFeeLabel =
    (input.boldFeeLabel ?? '').trim().slice(0, 50) || DEFAULT_BILLING_SETTINGS.boldFeeLabel || 'Cobro pasarela Bold';
  const boldPercent = clampPercent(input.boldPercent);
  const boldFixedCop = clampCopAmount(input.boldFixedCop);
  const boldPassFeeToPayer = input.boldPassFeeToPayer !== false;
  const boldMinAmountCop = clampCopAmount(input.boldMinAmountCop ?? 1000);
  const boldAllowedMethods =
    (input.boldAllowedMethods ?? '').trim().slice(0, 140) ||
    DEFAULT_BILLING_SETTINGS.boldAllowedMethods ||
    'PSE, Tarjetas, Nequi, Botón Bancolombia';
  const invoicePrefix = (input.invoicePrefix ?? '').trim().slice(0, 20);
  const invoiceFooterNote = (input.invoiceFooterNote ?? '').trim().slice(0, 240);
  const showBreakdownOnPdf = input.showBreakdownOnPdf !== false;

  const rawPublicKey =
    typeof input.boldPublicApiKey === 'string' ? input.boldPublicApiKey.trim() : '';
  if (rawPublicKey && !sanitizeBoldPublicApiKey(rawPublicKey)) {
    throw new Error(
      'La Llave de identidad pública de Bold debe tener entre 24 y 80 caracteres alfanuméricos (no ingreses la Llave secreta de 22 caracteres).'
    );
  }
  const cleanPublicKey = sanitizeBoldPublicApiKey(rawPublicKey);

  try {
    await setDoc(doc(db, BILLING_SETTINGS_COLLECTION, BILLING_SETTINGS_DOC_ID), {
      taxLabel: cleanLabel,
      taxPercent,
      taxFixedCop,
      secondaryTaxLabel,
      secondaryTaxPercent,
      secondaryTaxFixedCop,
      taxRegime,
      lateFeePercent,
      lateFeeFixedCop,
      roundingStepCop,
      boldFeeLabel,
      boldPercent,
      boldFixedCop,
      boldPassFeeToPayer,
      boldMinAmountCop,
      boldAllowedMethods,
      invoicePrefix,
      invoiceFooterNote,
      showBreakdownOnPdf,
      applyToUnpaidOnly: true,
      boldPublicApiKey: cleanPublicKey,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    taxLabel: cleanLabel,
    taxPercent,
    taxFixedCop,
    secondaryTaxLabel,
    secondaryTaxPercent,
    secondaryTaxFixedCop,
    taxRegime,
    lateFeePercent,
    lateFeeFixedCop,
    roundingStepCop,
    boldFeeLabel,
    boldPercent,
    boldFixedCop,
    boldPassFeeToPayer,
    boldMinAmountCop,
    boldAllowedMethods,
    invoicePrefix,
    invoiceFooterNote,
    showBreakdownOnPdf,
    applyToUnpaidOnly: true,
    boldPublicApiKey: cleanPublicKey,
    updatedBy: uid,
    updatedAt: new Date().toISOString(),
  };
}

