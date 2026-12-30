import {
  getSupabaseClient,
  requireVerifiedSupabaseAdmin,
} from '../lib/supabase';
import { resolveSupabaseEdgeFunction } from '../lib/apiUrl';
import {
  clampCopAmount,
  clampPercent,
  DEFAULT_BILLING_SETTINGS,
  sanitizeBoldPublicApiKey,
  type BillingSettings,
} from '../utils/billingCalc';
import type {
  PaymentInput,
  PaymentRecord,
  PazYSalvoRecord,
} from './firestoreTramites';

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const HTTPS_URL_REGEX = /^https:\/\/.+/;

interface PaymentRow {
  id: string;
  cedula: string;
  reference: string;
  amount: string;
  concept: string;
  is_paid: boolean;
  has_due_date: boolean;
  due_date: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

interface PazYSalvoRow {
  id: string;
  cedula: string;
  registration_number: string;
  name: string;
  description: string;
  download_url: string;
  is_published: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface BillingSettingsRow {
  id: string;
  tax_label: string;
  tax_percent: number | string;
  tax_fixed_cop: number | string;
  bold_percent: number | string;
  bold_fixed_cop: number | string;
  apply_to_unpaid_only: boolean;
  bold_public_api_key: string;
  updated_by?: string;
  updated_at?: string;
}

function mapRowToPayment(row: PaymentRow): PaymentRecord {
  return {
    id: String(row.id),
    storageMode: 'multi',
    cedula: String(row.cedula ?? ''),
    reference: String(row.reference ?? ''),
    amount: String(row.amount ?? ''),
    concept: String(row.concept ?? ''),
    isPaid: Boolean(row.is_paid),
    hasDueDate: Boolean(row.has_due_date),
    dueDate: String(row.due_date ?? ''),
    updatedBy: String(row.updated_by ?? ''),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

function mapRowToPazYSalvo(row: PazYSalvoRow): PazYSalvoRecord {
  return {
    id: String(row.id),
    cedula: String(row.cedula ?? ''),
    registrationNumber: String(row.registration_number ?? ''),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    downloadUrl: String(row.download_url ?? ''),
    isPublished: Boolean(row.is_published),
    createdBy: String(row.created_by ?? ''),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

function mapRowToBillingSettings(row: BillingSettingsRow | null | undefined): BillingSettings {
  if (!row) return { ...DEFAULT_BILLING_SETTINGS };
  const rawLabel = typeof row.tax_label === 'string' ? row.tax_label.trim().slice(0, 40) : '';
  return {
    taxLabel: rawLabel || DEFAULT_BILLING_SETTINGS.taxLabel,
    taxPercent: clampPercent(Number(row.tax_percent)),
    taxFixedCop: clampCopAmount(Number(row.tax_fixed_cop)),
    boldPercent: clampPercent(Number(row.bold_percent)),
    boldFixedCop: clampCopAmount(Number(row.bold_fixed_cop)),
    applyToUnpaidOnly: row.apply_to_unpaid_only !== false,
    boldPublicApiKey: sanitizeBoldPublicApiKey(row.bold_public_api_key),
    updatedBy: row.updated_by || undefined,
    updatedAt: row.updated_at || undefined,
  };
}

function sanitizePaymentInput(input: PaymentInput) {
  const cleanCedula = input.cedula.replace(/\D/g, '');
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
    cleanCedula,
    cleanRef,
    cleanAmount,
    cleanConcept,
    isPaid: Boolean(input.isPaid),
    hasDueDate,
    cleanDueDate,
  };
}

export async function getPublicPaymentsByCedulaFromSupabase(
  rawCedula: string
): Promise<PaymentRecord[]> {
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase no está configurado.');

  const { data, error } = await client.rpc('lookup_payments_by_cedula', {
    p_cedula: cleanCedula,
  });
  if (error) {
    throw new Error(error.message || 'No se pudieron consultar los pagos en Supabase.');
  }
  const rows = Array.isArray(data) ? (data as PaymentRow[]) : [];
  return rows.map(mapRowToPayment);
}

export async function getPublicPazYSalvosByCedulaFromSupabase(
  rawCedula: string
): Promise<PazYSalvoRecord[]> {
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) {
    throw new Error('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
  }
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase no está configurado.');

  const { data, error } = await client.rpc('lookup_paz_y_salvos_by_cedula', {
    p_cedula: cleanCedula,
  });
  if (error) {
    throw new Error(error.message || 'No se pudieron consultar los Paz y Salvo en Supabase.');
  }
  const rows = Array.isArray(data) ? (data as PazYSalvoRow[]) : [];
  return rows.map(mapRowToPazYSalvo);
}

export function subscribeAdminPaymentsSupabase(
  onData: (items: PaymentRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData([]);
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('payments')
      .select('*')
      .order('updated_at', { ascending: false });
    if (!active) return;
    if (error) {
      onError?.('No se pudieron cargar las facturas desde Supabase.');
      return;
    }
    onData(((data ?? []) as PaymentRow[]).map(mapRowToPayment));
  };

  void load();

  const channel = client
    .channel(`admin-payments-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
      void load();
    })
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function createPaymentInSupabase(input: PaymentInput): Promise<PaymentRecord> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
  const s = sanitizePaymentInput(input);

  const { data, error } = await client
    .from('payments')
    .insert({
      cedula: s.cleanCedula,
      reference: s.cleanRef,
      amount: s.cleanAmount,
      concept: s.cleanConcept,
      is_paid: s.isPaid,
      has_due_date: s.hasDueDate,
      due_date: s.cleanDueDate,
      updated_by: user.email || user.id,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'No se pudo crear la factura en Supabase.');
  }
  return mapRowToPayment(data as PaymentRow);
}

export async function updatePaymentInSupabase(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>,
  input: PaymentInput
): Promise<PaymentRecord> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
  const s = sanitizePaymentInput({ ...input, cedula: target.cedula });

  const { data, error } = await client
    .from('payments')
    .update({
      reference: s.cleanRef,
      amount: s.cleanAmount,
      concept: s.cleanConcept,
      is_paid: s.isPaid,
      has_due_date: s.hasDueDate,
      due_date: s.cleanDueDate,
      updated_by: user.email || user.id,
    })
    .eq('id', target.id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'No se pudo actualizar la factura en Supabase.');
  }
  return mapRowToPayment(data as PaymentRow);
}

export async function togglePaymentPaidInSupabase(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>,
  nextIsPaid: boolean
): Promise<void> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
  const { error } = await client
    .from('payments')
    .update({
      is_paid: Boolean(nextIsPaid),
      updated_by: user.email || user.id,
    })
    .eq('id', target.id);

  if (error) {
    throw new Error(error.message || 'No se pudo cambiar el estado del pago en Supabase.');
  }
}

export async function deletePaymentInSupabase(
  target: Pick<PaymentRecord, 'id' | 'cedula' | 'storageMode'>
): Promise<void> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const { error } = await client.from('payments').delete().eq('id', target.id);
  if (error) {
    throw new Error(error.message || 'No se pudo eliminar la factura en Supabase.');
  }
}

export function subscribeAdminPazYSalvosSupabase(
  onData: (items: PazYSalvoRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData([]);
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('paz_y_salvos')
      .select('*')
      .order('created_at', { ascending: false });
    if (!active) return;
    if (error) {
      onError?.('No se pudieron cargar los registros de Paz y Salvo desde Supabase.');
      return;
    }
    onData(((data ?? []) as PazYSalvoRow[]).map(mapRowToPazYSalvo));
  };

  void load();

  const channel = client
    .channel(`admin-paz-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'paz_y_salvos' }, () => {
      void load();
    })
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function createPazYSalvoInSupabase(input: {
  cedula: string;
  registrationNumber: string;
  name: string;
  description: string;
  downloadUrl: string;
}): Promise<PazYSalvoRecord> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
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

  const { data, error } = await client
    .from('paz_y_salvos')
    .insert({
      cedula: cleanCedula,
      registration_number: registrationNumber,
      name,
      description,
      download_url: downloadUrl,
      is_published: true,
      created_by: user.email || user.id,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'No se pudo crear el Paz y Salvo en Supabase.');
  }
  return mapRowToPazYSalvo(data as PazYSalvoRow);
}

export async function updatePazYSalvoInSupabase(
  id: string,
  input: {
    cedula: string;
    registrationNumber: string;
    name: string;
    description: string;
    downloadUrl: string;
  }
): Promise<PazYSalvoRecord> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const cleanCedula = input.cedula.replace(/\D/g, '');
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

  const { data, error } = await client
    .from('paz_y_salvos')
    .update({
      cedula: cleanCedula,
      registration_number: registrationNumber,
      name,
      description,
      download_url: downloadUrl,
      is_published: true,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'No se pudo actualizar el Paz y Salvo en Supabase.');
  }
  return mapRowToPazYSalvo(data as PazYSalvoRow);
}

export async function deletePazYSalvoInSupabase(id: string): Promise<void> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const { error } = await client.from('paz_y_salvos').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'No se pudo eliminar el Paz y Salvo en Supabase.');
  }
}

export async function getBillingSettingsFromSupabase(): Promise<BillingSettings> {
  const client = getSupabaseClient();
  if (!client) return { ...DEFAULT_BILLING_SETTINGS };

  const { data, error } = await client
    .from('billing_settings')
    .select('*')
    .eq('id', 'global')
    .maybeSingle();

  if (error) {
    return { ...DEFAULT_BILLING_SETTINGS };
  }
  return mapRowToBillingSettings(data as BillingSettingsRow | null);
}

export function subscribeBillingSettingsSupabase(
  onData: (settings: BillingSettings) => void,
  onError?: (err: unknown) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData({ ...DEFAULT_BILLING_SETTINGS });
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('billing_settings')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();
    if (!active) return;
    if (error) {
      onError?.(error);
      return;
    }
    onData(mapRowToBillingSettings(data as BillingSettingsRow | null));
  };

  void load();

  const channel = client
    .channel(`billing-settings-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'billing_settings' }, () => {
      void load();
    })
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function saveBillingSettingsInSupabase(input: {
  taxLabel: string;
  taxPercent: number;
  taxFixedCop: number;
  boldPercent: number;
  boldFixedCop: number;
  boldPublicApiKey?: string;
}): Promise<BillingSettings> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
  const cleanLabel = input.taxLabel.trim().slice(0, 40) || 'Impuesto';
  const taxPercent = clampPercent(input.taxPercent);
  const taxFixedCop = clampCopAmount(input.taxFixedCop);
  const boldPercent = clampPercent(input.boldPercent);
  const boldFixedCop = clampCopAmount(input.boldFixedCop);
  const rawPublicKey =
    typeof input.boldPublicApiKey === 'string' ? input.boldPublicApiKey.trim() : '';
  if (rawPublicKey && !sanitizeBoldPublicApiKey(rawPublicKey)) {
    throw new Error(
      'La Llave de identidad pública de Bold debe tener entre 24 y 80 caracteres alfanuméricos (no ingreses la Llave secreta de 22 caracteres).'
    );
  }
  const cleanPublicKey = sanitizeBoldPublicApiKey(rawPublicKey);

  const { data, error } = await client
    .from('billing_settings')
    .upsert(
      {
        id: 'global',
        tax_label: cleanLabel,
        tax_percent: taxPercent,
        tax_fixed_cop: taxFixedCop,
        bold_percent: boldPercent,
        bold_fixed_cop: boldFixedCop,
        apply_to_unpaid_only: true,
        bold_public_api_key: cleanPublicKey,
        updated_by: user.email || user.id,
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'No se pudo guardar la configuración en Supabase.');
  }
  return mapRowToBillingSettings(data as BillingSettingsRow);
}

export interface SupabaseBoldApprovedRecord {
  invoiceId: string;
  reference: string;
  paymentLinkId: string;
  paymentMethod: string;
  amountDisplay: string;
  transactionDate: string;
}

export interface SupabaseBoldPaymentLedgerItem {
  id: number;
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
  status: string;
  eventType: string;
  boldPaymentId: string;
  boldSubject: string;
  paymentMethod: string;
  cardBrand: string;
  webhookEventId: string;
  transactionDate: string;
  firestoreSynced: boolean;
  createdAt: string;
  updatedAt: string;
}

interface BoldPaymentTableRow {
  id: number;
  payment_link_id: string;
  checkout_url: string;
  invoice_id: string;
  storage_mode: string;
  cedula: string;
  reference: string;
  concept: string;
  amount_display: string;
  amount_cop: string;
  currency: string;
  status: string;
  event_type: string;
  bold_payment_id: string;
  bold_subject: string;
  payment_method: string;
  card_brand: string;
  webhook_event_id: string;
  transaction_date: string;
  firestore_synced: boolean;
  created_at: string;
  updated_at: string;
}

let supabasePublicBoldPausedUntil = 0;

export interface SupabaseBoldStatusResponse {
  approved: SupabaseBoldApprovedRecord[];
  inProcess: SupabaseBoldApprovedRecord[];
  cancelled: SupabaseBoldApprovedRecord[];
}

function mapBoldStatusRow(row: Record<string, unknown>): SupabaseBoldApprovedRecord {
  return {
    invoiceId: String(row.invoice_id ?? ''),
    reference: String(row.reference ?? ''),
    paymentLinkId: String(row.payment_link_id ?? ''),
    paymentMethod: String(row.payment_method ?? ''),
    amountDisplay: String(row.amount_display ?? ''),
    transactionDate: String(row.transaction_date ?? ''),
  };
}

function isRpcMissingError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? '').toUpperCase();
  const msg = String(error.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function getPublicPaymentsByCedulaFromSupabaseSafe(
  rawCedula: string
): Promise<PaymentRecord[]> {
  if (Date.now() < supabasePublicBoldPausedUntil) return [];
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) return [];
  const client = getSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client.rpc('lookup_payments_by_cedula', {
      p_cedula: cleanCedula,
    });
    if (error || !Array.isArray(data)) {
      if (error && !isRpcMissingError(error)) {
        supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
      }
      return [];
    }
    return (data as PaymentRow[]).map(mapRowToPayment);
  } catch {
    supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
    return [];
  }
}

export async function getPublicApprovedBoldPaymentsByCedulaFromSupabase(
  rawCedula: string
): Promise<SupabaseBoldApprovedRecord[]> {
  if (Date.now() < supabasePublicBoldPausedUntil) return [];
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) return [];
  const client = getSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client.rpc('lookup_approved_bold_payments_by_cedula', {
      p_cedula: cleanCedula,
    });
    if (error || !Array.isArray(data)) {
      if (error) {
        supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
      }
      return [];
    }
    return (data as Record<string, unknown>[]).map(mapBoldStatusRow);
  } catch {
    supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
    return [];
  }
}

export async function getPublicBoldStatusByCedulaFromSupabase(
  rawCedula: string
): Promise<SupabaseBoldStatusResponse> {
  const empty: SupabaseBoldStatusResponse = { approved: [], inProcess: [], cancelled: [] };
  if (Date.now() < supabasePublicBoldPausedUntil) return empty;
  const cleanCedula = rawCedula.replace(/\D/g, '');
  if (!CEDULA_REGEX.test(cleanCedula)) return empty;
  const client = getSupabaseClient();
  if (!client) return empty;

  try {
    const { data, error } = await client.rpc('lookup_bold_status_by_cedula', {
      p_cedula: cleanCedula,
    });

    if (error) {
      if (isRpcMissingError(error)) {
        const legacyApproved = await getPublicApprovedBoldPaymentsByCedulaFromSupabase(cleanCedula);
        return { approved: legacyApproved, inProcess: [], cancelled: [] };
      }
      supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
      return empty;
    }

    if (!Array.isArray(data)) return empty;

    const approved: SupabaseBoldApprovedRecord[] = [];
    const inProcess: SupabaseBoldApprovedRecord[] = [];
    const cancelled: SupabaseBoldApprovedRecord[] = [];

    for (const rawRow of data as Record<string, unknown>[]) {
      const status = String(rawRow.status ?? '').trim().toUpperCase();
      const mapped = mapBoldStatusRow(rawRow);
      if (status === 'APPROVED') {
        approved.push(mapped);
      } else if (status === 'REJECTED' || status === 'VOIDED' || status === 'EXPIRED') {
        cancelled.push(mapped);
      } else if (status === 'PENDING') {
        inProcess.push(mapped);
      }
    }

    return { approved, inProcess, cancelled };
  } catch {
    supabasePublicBoldPausedUntil = Date.now() + 10 * 60 * 1000;
    return empty;
  }
}

export async function listAdminBoldPaymentsFromSupabase(): Promise<
  SupabaseBoldPaymentLedgerItem[]
> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const { data, error } = await client
    .from('bold_payments')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(300);

  if (error || !Array.isArray(data)) {
    return [];
  }
  return (data as BoldPaymentTableRow[]).map((row) => ({
    id: Number(row.id),
    paymentLinkId: String(row.payment_link_id ?? ''),
    checkoutUrl: String(row.checkout_url ?? ''),
    invoiceId: String(row.invoice_id ?? ''),
    storageMode: String(row.storage_mode ?? 'multi'),
    cedula: String(row.cedula ?? ''),
    reference: String(row.reference ?? ''),
    concept: String(row.concept ?? ''),
    amountDisplay: String(row.amount_display ?? ''),
    amountCop: Number(row.amount_cop) || 0,
    currency: String(row.currency ?? 'COP'),
    status: String(row.status ?? 'PENDING'),
    eventType: String(row.event_type ?? ''),
    boldPaymentId: String(row.bold_payment_id ?? ''),
    boldSubject: String(row.bold_subject ?? ''),
    paymentMethod: String(row.payment_method ?? ''),
    cardBrand: String(row.card_brand ?? ''),
    webhookEventId: String(row.webhook_event_id ?? ''),
    transactionDate: String(row.transaction_date ?? ''),
    firestoreSynced: Boolean(row.firestore_synced),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  }));
}

export async function markBoldPaymentSyncedInSupabase(id: number): Promise<void> {
  const { client } = await requireVerifiedSupabaseAdmin();
  await client.from('bold_payments').update({ firestore_synced: true }).eq('id', id);
}

export function subscribeAdminBoldPaymentsSupabase(
  onChange: () => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => undefined;

  const channel = client
    .channel(`admin-bold-payments-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bold_payments' }, () => {
      onChange();
    })
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export interface EdgeBoldLedgerConfig {
  apiKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  sandboxMode: boolean;
  webhookUrl: string;
  buttonReady?: boolean;
  apiScope?: string;
  webhookLooksLikeUrl?: boolean;
  keyWarning?: string;
}

export async function fetchAdminBoldLedgerViaEdge(options: {
  firebaseIdToken?: string | null;
  supabaseAccessToken?: string | null;
}): Promise<{
  items: SupabaseBoldPaymentLedgerItem[];
  config: EdgeBoldLedgerConfig | null;
} | null> {
  const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
  if (!edgeFn) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: edgeFn.anonKey,
    Authorization: `Bearer ${options.supabaseAccessToken || edgeFn.anonKey}`,
  };
  if (options.firebaseIdToken) {
    headers['X-Firebase-Token'] = options.firebaseIdToken;
  }

  try {
    const res = await fetch(edgeFn.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'admin_list_bold' }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      items?: SupabaseBoldPaymentLedgerItem[];
      config?: EdgeBoldLedgerConfig;
    };
    return {
      items: Array.isArray(json.items) ? json.items : [],
      config: json.config ?? null,
    };
  } catch {
    return null;
  }
}

export async function markBoldPaymentSyncedViaEdge(
  id: number,
  options: {
    firebaseIdToken?: string | null;
    supabaseAccessToken?: string | null;
  }
): Promise<SupabaseBoldPaymentLedgerItem | null> {
  const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
  if (!edgeFn) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: edgeFn.anonKey,
    Authorization: `Bearer ${options.supabaseAccessToken || edgeFn.anonKey}`,
  };
  if (options.firebaseIdToken) {
    headers['X-Firebase-Token'] = options.firebaseIdToken;
  }

  try {
    const res = await fetch(edgeFn.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'admin_sync_bold', id }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; item?: SupabaseBoldPaymentLedgerItem };
    return json.item ?? null;
  } catch {
    return null;
  }
}

export async function deleteAdminBoldPaymentsViaEdge(
  ids: number[],
  password: string,
  options: {
    firebaseIdToken?: string | null;
    supabaseAccessToken?: string | null;
  }
): Promise<{ ok: boolean; deletedIds?: number[]; error?: string } | null> {
  const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
  if (!edgeFn) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: edgeFn.anonKey,
    Authorization: `Bearer ${options.supabaseAccessToken || edgeFn.anonKey}`,
  };
  if (options.firebaseIdToken) {
    headers['X-Firebase-Token'] = options.firebaseIdToken;
  }

  try {
    const res = await fetch(edgeFn.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'admin_delete_bold', ids, password }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      deletedIds?: number[];
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || 'Contraseña incorrecta o error al eliminar registros de Pagos Bold.',
      };
    }
    return { ok: true, deletedIds: Array.isArray(json.deletedIds) ? json.deletedIds : ids };
  } catch {
    return null;
  }
}

export async function verifyAdminHistoryDeleteViaEdge(
  ids: string[],
  password: string,
  deleteAll: boolean,
  options: {
    firebaseIdToken?: string | null;
    supabaseAccessToken?: string | null;
  }
): Promise<{ ok: boolean; error?: string } | null> {
  const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
  if (!edgeFn) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: edgeFn.anonKey,
    Authorization: `Bearer ${options.supabaseAccessToken || edgeFn.anonKey}`,
  };
  if (options.firebaseIdToken) {
    headers['X-Firebase-Token'] = options.firebaseIdToken;
  }

  try {
    const res = await fetch(edgeFn.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode: 'admin_verify_history_delete',
        ids,
        all: deleteAll,
        password,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || 'Contraseña incorrecta. No se eliminó el historial.',
      };
    }
    return { ok: true };
  } catch {
    return null;
  }
}


