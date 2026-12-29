import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  FileSpreadsheet,
  Link2,
  Lock,
  Pencil,
  Percent,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatDocumentTypeLabel,
  VALID_DOCUMENT_TYPES,
  type BillingSettings,
  type BillingSettingsInput,
  type DocumentType,
  type PaymentRecord,
  type RoundingStepCop,
} from '../security/firestoreTramites';
import {
  calculateInvoiceBreakdown,
  clampCopAmount,
  clampPercent,
  formatCopAmount,
  hasActiveBillingCharges,
  sanitizeRoundingStep,
  VALID_ROUNDING_STEPS,
} from '../utils/billingCalc';
import { EXCEL_FILE_ACCEPT } from '../utils/spreadsheetParser';

export type PagosSubTab =
  | 'pagos'
  | 'pagos-bold'
  | 'registrar-personas'
  | 'impuestos-bold';
type RegisterMode = 'individual' | 'lista';
export type PaymentFilterKey = 'todos' | 'pagado' | 'pendiente' | 'mora' | 'sin-fecha';
type PaymentSortKey = 'recientes' | 'fecha-asc' | 'fecha-desc' | 'cedula-asc';
type BoldStatusFilterKey = 'todos' | 'APPROVED' | 'PENDING' | 'REJECTED';

const PAYMENT_CATEGORY_PRESETS = [
  'Matrícula',
  'Mensualidad',
  'Curso / Diplomado',
  'Certificado / Constancia',
  'Inscripción',
  'Donación',
  'Otro',
] as const;

const PAYMENT_METHOD_PRESETS = [
  'Pasarela Bold',
  'Transferencia bancaria',
  'Nequi / Daviplata',
  'Consignación',
  'Efectivo',
  'Otro',
] as const;

export interface BoldPaymentItem {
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

export interface BoldConfigStatus {
  apiKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  sandboxMode: boolean;
  webhookUrl: string;
  buttonReady?: boolean;
  apiScope?: string;
  webhookLooksLikeUrl?: boolean;
  keyWarning?: string;
}

export interface SavePaymentInput {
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

interface AdminPagosSectionProps {
  payments: PaymentRecord[];
  loading: boolean;
  isFirebaseAdmin: boolean;
  importing: boolean;
  notice: { type: 'ok' | 'err'; text: string } | null;
  boldPayments: BoldPaymentItem[];
  boldConfig: BoldConfigStatus | null;
  loadingBoldPayments: boolean;
  syncingBoldId: number | null;
  billingSettings: BillingSettings;
  onSaveBillingSettings: (
    input: BillingSettingsInput
  ) => Promise<{ ok: boolean; message: string }>;
  onClearNotice: () => void;
  onSavePayment: (
    input: SavePaymentInput,
    editingTarget?: PaymentRecord | null
  ) => Promise<{ ok: boolean; message: string }>;
  onUploadBulkFile: (file: File) => Promise<void>;
  onImportDriveUrl?: (driveUrl: string) => Promise<boolean>;
  onDownloadTemplate: () => void;
  onExportCsv: (rows: PaymentRecord[], label?: string) => void;
  onToggleStatus: (item: PaymentRecord) => Promise<void>;
  onDeletePayment: (item: PaymentRecord) => Promise<void>;
  onDeletePaymentsBulk?: (
    items: PaymentRecord[]
  ) => Promise<{ ok: boolean; deletedCount: number }>;
  onRefreshBoldPayments: () => void;
  onSyncBoldPayment: (item: BoldPaymentItem) => Promise<void>;
  onDownloadBoldReport?: (rows: BoldPaymentItem[], label?: string) => void;
  onDeleteBoldPayments?: (
    items: BoldPaymentItem[],
    password: string
  ) => Promise<{ ok: boolean; message: string }>;
  onToggleBoldSandbox?: (enabled: boolean) => Promise<void>;
  togglingBoldSandbox?: boolean;
  formatSpanishDate: (dateStr: string) => string;
  formatDateTime: (isoStr: string) => string;
  getTodayDateStamp: () => string;
  topBanner?: React.ReactNode;
}

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function isPaymentOverdue(item: PaymentRecord, todayStamp: string): boolean {
  return (
    !item.isPaid &&
    item.hasDueDate &&
    DATE_REGEX.test(item.dueDate) &&
    item.dueDate < todayStamp
  );
}

export function hasNoExpirationDate(item: PaymentRecord): boolean {
  return !item.hasDueDate || !DATE_REGEX.test(item.dueDate);
}

export default function AdminPagosSection({
  payments,
  loading,
  isFirebaseAdmin,
  importing,
  notice,
  boldPayments,
  boldConfig,
  loadingBoldPayments,
  syncingBoldId,
  billingSettings,
  onSaveBillingSettings,
  onClearNotice,
  onSavePayment,
  onUploadBulkFile,
  onImportDriveUrl,
  onDownloadTemplate,
  onExportCsv,
  onToggleStatus,
  onDeletePayment,
  onDeletePaymentsBulk,
  onRefreshBoldPayments,
  onSyncBoldPayment,
  onDownloadBoldReport,
  onDeleteBoldPayments,
  onToggleBoldSandbox,
  togglingBoldSandbox = false,
  formatSpanishDate,
  formatDateTime,
  getTodayDateStamp,
  topBanner,
}: AdminPagosSectionProps) {
  const [subTab, setSubTab] = useState<PagosSubTab>('pagos');
  const [registerMode, setRegisterMode] = useState<RegisterMode>('individual');

  // Table filters & search
  const [statusFilter, setStatusFilter] = useState<PaymentFilterKey>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<PaymentSortKey>('recientes');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkDeletingPayments, setBulkDeletingPayments] = useState(false);

  // Bold payments sub-tab state
  const [boldFilter, setBoldFilter] = useState<BoldStatusFilterKey>('todos');
  const [boldSearch, setBoldSearch] = useState('');
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [selectedBoldIds, setSelectedBoldIds] = useState<Set<number>>(() => new Set());
  const [boldDeleteTargets, setBoldDeleteTargets] = useState<BoldPaymentItem[] | null>(null);
  const [boldDeletePassword, setBoldDeletePassword] = useState('');
  const [boldDeleteError, setBoldDeleteError] = useState('');
  const [boldDeleting, setBoldDeleting] = useState(false);

  // Person-by-person registration form state
  const [pDocumentType, setPDocumentType] = useState<DocumentType>('CC');
  const [pCedula, setPCedula] = useState('');
  const [pHolderName, setPHolderName] = useState('');
  const [pHolderEmail, setPHolderEmail] = useState('');
  const [pHolderPhone, setPHolderPhone] = useState('');
  const [pCity, setPCity] = useState('');
  const [pCategory, setPCategory] = useState('');
  const [pBillingPeriod, setPBillingPeriod] = useState('');
  const [pDiscountCop, setPDiscountCop] = useState('0');
  const [pPaymentMethodManual, setPPaymentMethodManual] = useState('Pasarela Bold');
  const [pInternalNotes, setPInternalNotes] = useState('');
  const [pReference, setPReference] = useState('');
  const [pAmount, setPAmount] = useState('');
  const [pConcept, setPConcept] = useState('');
  const [pIsPaid, setPIsPaid] = useState(false);
  const [pNoDueDate, setPNoDueDate] = useState(false);
  const [pDueDate, setPDueDate] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const [formLocalError, setFormLocalError] = useState('');

  // Global Tax & Bold Fees editor state
  const [cfgTaxLabel, setCfgTaxLabel] = useState(billingSettings.taxLabel || 'Impuesto');
  const [cfgTaxPercent, setCfgTaxPercent] = useState(String(billingSettings.taxPercent || 0));
  const [cfgTaxFixed, setCfgTaxFixed] = useState(String(billingSettings.taxFixedCop || 0));
  const [cfgSecTaxLabel, setCfgSecTaxLabel] = useState(billingSettings.secondaryTaxLabel || '');
  const [cfgSecTaxPercent, setCfgSecTaxPercent] = useState(
    String(billingSettings.secondaryTaxPercent || 0)
  );
  const [cfgSecTaxFixed, setCfgSecTaxFixed] = useState(
    String(billingSettings.secondaryTaxFixedCop || 0)
  );
  const [cfgTaxRegime, setCfgTaxRegime] = useState(
    billingSettings.taxRegime || 'Entidad Sin Ánimo de Lucro'
  );
  const [cfgLateFeePercent, setCfgLateFeePercent] = useState(
    String(billingSettings.lateFeePercent || 0)
  );
  const [cfgLateFeeFixed, setCfgLateFeeFixed] = useState(
    String(billingSettings.lateFeeFixedCop || 0)
  );
  const [cfgRoundingStep, setCfgRoundingStep] = useState<RoundingStepCop>(
    sanitizeRoundingStep(billingSettings.roundingStepCop)
  );
  const [cfgBoldFeeLabel, setCfgBoldFeeLabel] = useState(
    billingSettings.boldFeeLabel || 'Cobro pasarela Bold'
  );
  const [cfgBoldPercent, setCfgBoldPercent] = useState(String(billingSettings.boldPercent || 0));
  const [cfgBoldFixed, setCfgBoldFixed] = useState(String(billingSettings.boldFixedCop || 0));
  const [cfgBoldPassFeeToPayer, setCfgBoldPassFeeToPayer] = useState(
    billingSettings.boldPassFeeToPayer !== false
  );
  const [cfgBoldMinAmount, setCfgBoldMinAmount] = useState(
    String(billingSettings.boldMinAmountCop ?? 1000)
  );
  const [cfgBoldAllowedMethods, setCfgBoldAllowedMethods] = useState(
    billingSettings.boldAllowedMethods || 'PSE, Tarjetas, Nequi, Botón Bancolombia'
  );
  const [cfgInvoicePrefix, setCfgInvoicePrefix] = useState(
    billingSettings.invoicePrefix || 'ULEP-'
  );
  const [cfgInvoiceFooterNote, setCfgInvoiceFooterNote] = useState(
    billingSettings.invoiceFooterNote || ''
  );
  const [cfgShowBreakdownOnPdf, setCfgShowBreakdownOnPdf] = useState(
    billingSettings.showBreakdownOnPdf !== false
  );
  const [cfgBoldPublicApiKey, setCfgBoldPublicApiKey] = useState(
    billingSettings.boldPublicApiKey || ''
  );
  const [cfgSampleBase, setCfgSampleBase] = useState('150000');
  const [cfgSampleDiscount, setCfgSampleDiscount] = useState('0');
  const [cfgSampleOverdue, setCfgSampleOverdue] = useState(false);
  const [savingBillingCfg, setSavingBillingCfg] = useState(false);

  React.useEffect(() => {
    setCfgTaxLabel(billingSettings.taxLabel || 'Impuesto');
    setCfgTaxPercent(String(billingSettings.taxPercent || 0));
    setCfgTaxFixed(String(billingSettings.taxFixedCop || 0));
    setCfgSecTaxLabel(billingSettings.secondaryTaxLabel || '');
    setCfgSecTaxPercent(String(billingSettings.secondaryTaxPercent || 0));
    setCfgSecTaxFixed(String(billingSettings.secondaryTaxFixedCop || 0));
    setCfgTaxRegime(billingSettings.taxRegime || 'Entidad Sin Ánimo de Lucro');
    setCfgLateFeePercent(String(billingSettings.lateFeePercent || 0));
    setCfgLateFeeFixed(String(billingSettings.lateFeeFixedCop || 0));
    setCfgRoundingStep(sanitizeRoundingStep(billingSettings.roundingStepCop));
    setCfgBoldFeeLabel(billingSettings.boldFeeLabel || 'Cobro pasarela Bold');
    setCfgBoldPercent(String(billingSettings.boldPercent || 0));
    setCfgBoldFixed(String(billingSettings.boldFixedCop || 0));
    setCfgBoldPassFeeToPayer(billingSettings.boldPassFeeToPayer !== false);
    setCfgBoldMinAmount(String(billingSettings.boldMinAmountCop ?? 1000));
    setCfgBoldAllowedMethods(
      billingSettings.boldAllowedMethods || 'PSE, Tarjetas, Nequi, Botón Bancolombia'
    );
    setCfgInvoicePrefix(billingSettings.invoicePrefix || 'ULEP-');
    setCfgInvoiceFooterNote(billingSettings.invoiceFooterNote || '');
    setCfgShowBreakdownOnPdf(billingSettings.showBreakdownOnPdf !== false);
    setCfgBoldPublicApiKey(billingSettings.boldPublicApiKey || '');
  }, [billingSettings]);

  // Edit modal state (triggered from Pagos table)
  const [editingItem, setEditingItem] = useState<PaymentRecord | null>(null);
  const [editDocumentType, setEditDocumentType] = useState<DocumentType>('CC');
  const [editHolderName, setEditHolderName] = useState('');
  const [editHolderEmail, setEditHolderEmail] = useState('');
  const [editHolderPhone, setEditHolderPhone] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editBillingPeriod, setEditBillingPeriod] = useState('');
  const [editDiscountCop, setEditDiscountCop] = useState('0');
  const [editPaymentMethodManual, setEditPaymentMethodManual] = useState('');
  const [editInternalNotes, setEditInternalNotes] = useState('');
  const [editReference, setEditReference] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editConcept, setEditConcept] = useState('');
  const [editIsPaid, setEditIsPaid] = useState(false);
  const [editNoDueDate, setEditNoDueDate] = useState(false);
  const [editDueDate, setEditDueDate] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  // Bulk list tab state
  const [dragActive, setDragActive] = useState(false);
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveUrlError, setDriveUrlError] = useState('');
  const [exportFilter, setExportFilter] = useState<PaymentFilterKey>('todos');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayStamp = getTodayDateStamp();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  React.useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const boldCounts = useMemo(() => {
    let approved = 0;
    let pending = 0;
    let rejected = 0;
    for (const row of boldPayments) {
      if (row.status === 'APPROVED') approved += 1;
      else if (row.status === 'REJECTED' || row.status === 'VOIDED') rejected += 1;
      else pending += 1;
    }
    return { total: boldPayments.length, approved, pending, rejected };
  }, [boldPayments]);

  const approvedBoldLookup = useMemo(() => {
    const byInvoiceId = new Set<string>();
    const byCedulaRef = new Set<string>();
    const byCedulaSlug = new Set<string>();
    for (const row of boldPayments) {
      if (row.status !== 'APPROVED') continue;
      if (row.invoiceId) byInvoiceId.add(row.invoiceId);
      if (row.cedula && row.reference) {
        byCedulaRef.add(`${row.cedula}::${row.reference.trim().toLowerCase()}`);
        const slug = row.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
        if (slug) byCedulaSlug.add(`${row.cedula}::${slug}`);
      }
    }
    return { byInvoiceId, byCedulaRef, byCedulaSlug };
  }, [boldPayments]);

  const inProcessBoldLookup = useMemo(() => {
    const WINDOW_MS = 24 * 60 * 60 * 1000;
    const byInvoiceId = new Set<string>();
    const byCedulaRef = new Set<string>();
    const byCedulaSlug = new Set<string>();
    for (const row of boldPayments) {
      if (row.status !== 'PENDING') continue;
      const rawTs = (row.updatedAt || row.transactionDate || row.createdAt || '').trim();
      const parsedTs =
        Date.parse(rawTs) ||
        Date.parse(rawTs.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
      if (!parsedTs || Number.isNaN(parsedTs) || nowMs - parsedTs >= WINDOW_MS) {
        continue;
      }
      if (row.invoiceId) byInvoiceId.add(row.invoiceId);
      if (row.cedula && row.reference) {
        byCedulaRef.add(`${row.cedula}::${row.reference.trim().toLowerCase()}`);
        const slug = row.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
        if (slug) byCedulaSlug.add(`${row.cedula}::${slug}`);
      }
    }
    return { byInvoiceId, byCedulaRef, byCedulaSlug };
  }, [boldPayments, nowMs]);

  const isInvoiceBoldApproved = (item: PaymentRecord): boolean => {
    if (approvedBoldLookup.byInvoiceId.has(item.id)) return true;
    if (approvedBoldLookup.byCedulaRef.has(`${item.cedula}::${item.reference.trim().toLowerCase()}`)) {
      return true;
    }
    const slug = item.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    return Boolean(slug && approvedBoldLookup.byCedulaSlug.has(`${item.cedula}::${slug}`));
  };

  const isInvoiceBoldInProcess = (item: PaymentRecord): boolean => {
    if (inProcessBoldLookup.byInvoiceId.has(item.id)) return true;
    if (
      inProcessBoldLookup.byCedulaRef.has(`${item.cedula}::${item.reference.trim().toLowerCase()}`)
    ) {
      return true;
    }
    const slug = item.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    return Boolean(slug && inProcessBoldLookup.byCedulaSlug.has(`${item.cedula}::${slug}`));
  };

  const isEffectivelyPaid = (item: PaymentRecord): boolean =>
    item.isPaid || isInvoiceBoldApproved(item);

  const counts = useMemo(() => {
    let pagado = 0;
    let pendiente = 0;
    let mora = 0;
    let sinFecha = 0;

    for (const item of payments) {
      const paid = isEffectivelyPaid(item);
      if (paid) {
        pagado += 1;
      } else {
        pendiente += 1;
      }
      if (!paid && isPaymentOverdue(item, todayStamp)) {
        mora += 1;
      }
      if (hasNoExpirationDate(item)) {
        sinFecha += 1;
      }
    }

    return {
      todos: payments.length,
      pagado,
      pendiente,
      mora,
      sinFecha,
    };
  }, [payments, todayStamp, approvedBoldLookup]);

  const filterByKey = (list: PaymentRecord[], key: PaymentFilterKey): PaymentRecord[] => {
    switch (key) {
      case 'pagado':
        return list.filter((item) => isEffectivelyPaid(item));
      case 'pendiente':
        return list.filter((item) => !isEffectivelyPaid(item));
      case 'mora':
        return list.filter((item) => !isEffectivelyPaid(item) && isPaymentOverdue(item, todayStamp));
      case 'sin-fecha':
        return list.filter((item) => hasNoExpirationDate(item));
      default:
        return list;
    }
  };

  const filteredPayments = useMemo(() => {
    const byStatus = filterByKey(payments, statusFilter);
    const q = searchQuery.trim().toLowerCase();
    const bySearch = q
      ? byStatus.filter(
          (item) =>
            item.cedula.toLowerCase().includes(q) ||
            (item.holderName || '').toLowerCase().includes(q) ||
            (item.holderEmail || '').toLowerCase().includes(q) ||
            (item.holderPhone || '').toLowerCase().includes(q) ||
            (item.city || '').toLowerCase().includes(q) ||
            (item.category || '').toLowerCase().includes(q) ||
            (item.billingPeriod || '').toLowerCase().includes(q) ||
            (item.paymentMethodManual || '').toLowerCase().includes(q) ||
            (item.internalNotes || '').toLowerCase().includes(q) ||
            item.reference.toLowerCase().includes(q) ||
            item.concept.toLowerCase().includes(q) ||
            item.amount.toLowerCase().includes(q)
        )
      : byStatus;

    const sorted = [...bySearch];
    sorted.sort((a, b) => {
      if (sortBy === 'cedula-asc') {
        return a.cedula.localeCompare(b.cedula, 'es', { numeric: true });
      }
      if (sortBy === 'fecha-asc') {
        const da = a.hasDueDate && DATE_REGEX.test(a.dueDate) ? a.dueDate : '9999-12-31';
        const db = b.hasDueDate && DATE_REGEX.test(b.dueDate) ? b.dueDate : '9999-12-31';
        return da.localeCompare(db);
      }
      if (sortBy === 'fecha-desc') {
        const da = a.hasDueDate && DATE_REGEX.test(a.dueDate) ? a.dueDate : '0000-01-01';
        const db = b.hasDueDate && DATE_REGEX.test(b.dueDate) ? b.dueDate : '0000-01-01';
        return db.localeCompare(da);
      }
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });

    return sorted;
  }, [payments, statusFilter, searchQuery, sortBy, todayStamp, approvedBoldLookup]);

  const exportRows = useMemo(
    () => filterByKey(payments, exportFilter),
    [payments, exportFilter, todayStamp, approvedBoldLookup]
  );

  const filteredBoldPayments = useMemo(() => {
    const q = boldSearch.trim().toLowerCase();
    return boldPayments.filter((row) => {
      if (boldFilter === 'APPROVED' && row.status !== 'APPROVED') return false;
      if (boldFilter === 'PENDING' && row.status !== 'PENDING') return false;
      if (boldFilter === 'REJECTED' && row.status !== 'REJECTED' && row.status !== 'VOIDED') {
        return false;
      }
      if (!q) return true;
      return (
        row.cedula.toLowerCase().includes(q) ||
        row.reference.toLowerCase().includes(q) ||
        row.paymentLinkId.toLowerCase().includes(q) ||
        row.boldPaymentId.toLowerCase().includes(q) ||
        row.paymentMethod.toLowerCase().includes(q) ||
        row.concept.toLowerCase().includes(q)
      );
    });
  }, [boldPayments, boldFilter, boldSearch]);

  // Keep selections synced whenever records change
  React.useEffect(() => {
    setSelectedPaymentIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(payments.map((p) => p.id));
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [payments]);

  React.useEffect(() => {
    setSelectedBoldIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(boldPayments.map((b) => b.id));
      const next = new Set<number>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [boldPayments]);

  const selectedPaymentItems = useMemo(
    () => payments.filter((item) => selectedPaymentIds.has(item.id)),
    [payments, selectedPaymentIds]
  );

  const selectedUniqueUsersCount = useMemo(
    () => new Set(selectedPaymentItems.map((item) => item.cedula)).size,
    [selectedPaymentItems]
  );

  const allFilteredPaymentsSelected =
    filteredPayments.length > 0 &&
    filteredPayments.every((item) => selectedPaymentIds.has(item.id));
  const someFilteredPaymentsSelected =
    filteredPayments.some((item) => selectedPaymentIds.has(item.id)) &&
    !allFilteredPaymentsSelected;

  const selectedBoldItems = useMemo(
    () => boldPayments.filter((item) => selectedBoldIds.has(item.id)),
    [boldPayments, selectedBoldIds]
  );

  const allFilteredBoldSelected =
    filteredBoldPayments.length > 0 &&
    filteredBoldPayments.every((item) => selectedBoldIds.has(item.id));
  const someFilteredBoldSelected =
    filteredBoldPayments.some((item) => selectedBoldIds.has(item.id)) && !allFilteredBoldSelected;

  const toggleSelectPayment = (id: string) => {
    setSelectedPaymentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFilteredPayments = () => {
    setSelectedPaymentIds((prev) => {
      const next = new Set(prev);
      if (allFilteredPaymentsSelected) {
        for (const item of filteredPayments) next.delete(item.id);
      } else {
        for (const item of filteredPayments) next.add(item.id);
      }
      return next;
    });
  };

  const selectEveryPayment = () => {
    setSelectedPaymentIds(new Set(payments.map((item) => item.id)));
  };

  const handleConfirmBulkDeletePayments = async () => {
    if (!onDeletePaymentsBulk || selectedPaymentItems.length === 0 || bulkDeletingPayments) return;
    setBulkDeletingPayments(true);
    try {
      const res = await onDeletePaymentsBulk(selectedPaymentItems);
      if (res.ok) {
        setSelectedPaymentIds(new Set());
        setBulkDeleteConfirmOpen(false);
      }
    } finally {
      setBulkDeletingPayments(false);
    }
  };

  const toggleSelectBold = (id: number) => {
    setSelectedBoldIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFilteredBold = () => {
    setSelectedBoldIds((prev) => {
      const next = new Set(prev);
      if (allFilteredBoldSelected) {
        for (const row of filteredBoldPayments) next.delete(row.id);
      } else {
        for (const row of filteredBoldPayments) next.add(row.id);
      }
      return next;
    });
  };

  const openBoldDeleteModal = (targets: BoldPaymentItem[]) => {
    if (targets.length === 0) return;
    setBoldDeleteTargets(targets);
    setBoldDeletePassword('');
    setBoldDeleteError('');
  };

  const closeBoldDeleteModal = () => {
    if (boldDeleting) return;
    setBoldDeleteTargets(null);
    setBoldDeletePassword('');
    setBoldDeleteError('');
  };

  const handleSubmitBoldDelete = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!onDeleteBoldPayments || !boldDeleteTargets || boldDeleteTargets.length === 0 || boldDeleting) {
      return;
    }
    if (!boldDeletePassword.trim()) {
      setBoldDeleteError('Ingresa la contraseña para confirmar y descargar el respaldo.');
      return;
    }
    setBoldDeleting(true);
    setBoldDeleteError('');
    try {
      const res = await onDeleteBoldPayments(boldDeleteTargets, boldDeletePassword);
      if (res.ok) {
        const deletedIds = new Set(boldDeleteTargets.map((t) => t.id));
        setSelectedBoldIds((prev) => {
          const next = new Set(prev);
          for (const id of deletedIds) next.delete(id);
          return next;
        });
        setBoldDeleteTargets(null);
        setBoldDeletePassword('');
        setBoldDeleteError('');
      } else {
        setBoldDeleteError(res.message);
      }
    } finally {
      setBoldDeleting(false);
    }
  };

  const generateSuggestedReference = () => {
    const rawPrefix = (billingSettings.invoicePrefix || 'ULEP-').trim().toUpperCase();
    const prefix = rawPrefix.endsWith('-') ? rawPrefix : `${rawPrefix}-`;
    const now = new Date();
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rand = String(Math.floor(1000 + Math.random() * 9000));
    setPReference(`${prefix}${ym}-${rand}`.slice(0, 60));
  };

  const resetCreateForm = () => {
    setPDocumentType('CC');
    setPCedula('');
    setPHolderName('');
    setPHolderEmail('');
    setPHolderPhone('');
    setPCity('');
    setPCategory('');
    setPBillingPeriod('');
    setPDiscountCop('0');
    setPPaymentMethodManual('Pasarela Bold');
    setPInternalNotes('');
    setPReference('');
    setPAmount('');
    setPConcept('');
    setPIsPaid(false);
    setPNoDueDate(false);
    setPDueDate('');
    setFormLocalError('');
  };

  const handleCreateSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormLocalError('');
    onClearNotice();

    if (!isFirebaseAdmin) {
      setFormLocalError(
        'Conecta primero tu cuenta Google autorizada para guardar registros en Firestore.'
      );
      return;
    }

    const cleanCedula = pCedula.replace(/\D/g, '');
    const cleanRef = pReference.trim().slice(0, 60);
    const cleanAmount = pAmount.trim().slice(0, 40);
    const cleanConcept = pConcept.trim().slice(0, 160);
    const hasDueDate = !pNoDueDate;
    const cleanDueDate = hasDueDate ? pDueDate.trim() : '';

    if (!CEDULA_REGEX.test(cleanCedula)) {
      setFormLocalError('Ingresa un número de documento válido (solo dígitos, entre 5 y 15 números).');
      return;
    }
    if (!cleanRef) {
      setFormLocalError('Ingresa el número de referencia del pago.');
      return;
    }
    if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
      setFormLocalError(
        'Selecciona una fecha límite válida o marca la opción "Sin fecha límite".'
      );
      return;
    }

    setSavingNew(true);
    try {
      const res = await onSavePayment(
        {
          documentType: pDocumentType,
          cedula: cleanCedula,
          holderName: pHolderName.trim().slice(0, 140),
          holderEmail: pHolderEmail.trim().slice(0, 160),
          holderPhone: pHolderPhone.trim().slice(0, 40),
          city: pCity.trim().slice(0, 80),
          category: pCategory.trim().slice(0, 80),
          billingPeriod: pBillingPeriod.trim().slice(0, 60),
          discountCop: clampCopAmount(pDiscountCop),
          paymentMethodManual: pPaymentMethodManual.trim().slice(0, 60),
          internalNotes: pInternalNotes.trim().slice(0, 400),
          reference: cleanRef,
          amount: cleanAmount,
          concept: cleanConcept,
          isPaid: pIsPaid,
          hasDueDate,
          dueDate: cleanDueDate,
        },
        null
      );
      if (res.ok) {
        resetCreateForm();
      } else {
        setFormLocalError(res.message);
      }
    } finally {
      setSavingNew(false);
    }
  };

  const openEditModal = (item: PaymentRecord) => {
    setEditingItem(item);
    setEditDocumentType(item.documentType || 'CC');
    setEditHolderName(item.holderName || '');
    setEditHolderEmail(item.holderEmail || '');
    setEditHolderPhone(item.holderPhone || '');
    setEditCity(item.city || '');
    setEditCategory(item.category || '');
    setEditBillingPeriod(item.billingPeriod || '');
    setEditDiscountCop(String(item.discountCop || 0));
    setEditPaymentMethodManual(item.paymentMethodManual || '');
    setEditInternalNotes(item.internalNotes || '');
    setEditReference(item.reference);
    setEditAmount(item.amount);
    setEditConcept(item.concept);
    setEditIsPaid(item.isPaid);
    setEditNoDueDate(!item.hasDueDate);
    setEditDueDate(item.hasDueDate ? item.dueDate : '');
    setEditError('');
  };

  const closeEditModal = () => {
    if (editSaving) return;
    setEditingItem(null);
    setEditError('');
  };

  const handleEditSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingItem) return;
    setEditError('');

    const cleanRef = editReference.trim().slice(0, 60);
    const cleanAmount = editAmount.trim().slice(0, 40);
    const cleanConcept = editConcept.trim().slice(0, 160);
    const hasDueDate = !editNoDueDate;
    const cleanDueDate = hasDueDate ? editDueDate.trim() : '';

    if (!cleanRef) {
      setEditError('Ingresa el número de referencia del pago.');
      return;
    }
    if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
      setEditError(
        'Selecciona una fecha límite válida o marca la opción "Sin fecha de caducidad".'
      );
      return;
    }

    setEditSaving(true);
    try {
      const res = await onSavePayment(
        {
          documentType: editDocumentType,
          cedula: editingItem.cedula,
          holderName: editHolderName.trim().slice(0, 140),
          holderEmail: editHolderEmail.trim().slice(0, 160),
          holderPhone: editHolderPhone.trim().slice(0, 40),
          city: editCity.trim().slice(0, 80),
          category: editCategory.trim().slice(0, 80),
          billingPeriod: editBillingPeriod.trim().slice(0, 60),
          discountCop: clampCopAmount(editDiscountCop),
          paymentMethodManual: editPaymentMethodManual.trim().slice(0, 60),
          internalNotes: editInternalNotes.trim().slice(0, 400),
          reference: cleanRef,
          amount: cleanAmount,
          concept: cleanConcept,
          isPaid: editIsPaid,
          hasDueDate,
          dueDate: cleanDueDate,
        },
        editingItem
      );
      if (res.ok) {
        setEditingItem(null);
      } else {
        setEditError(res.message);
      }
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleRowStatus = async (item: PaymentRecord) => {
    setTogglingId(item.id);
    try {
      await onToggleStatus(item);
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (item: PaymentRecord) => {
    setDeletingId(item.id);
    try {
      await onDeletePayment(item);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void onUploadBulkFile(file);
    }
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (importing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void onUploadBulkFile(file);
    }
  };

  const handleDriveUrlSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!onImportDriveUrl || importing) return;
    const cleaned = driveUrlInput.trim();
    if (!cleaned) {
      setDriveUrlError('Pega primero el enlace compartido de Google Drive o Google Sheets.');
      return;
    }
    setDriveUrlError('');
    const ok = await onImportDriveUrl(cleaned);
    if (ok) {
      setDriveUrlInput('');
    }
  };

  const hasActiveTableFilters =
    statusFilter !== 'todos' || searchQuery.trim().length > 0 || sortBy !== 'recientes';

  return (
    <div>
      {/* Sticky Full-Width Panel Header with Sub-Tabs Navigation */}
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-xs border-b border-border-subtle">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3 flex items-center justify-center overflow-x-auto">
          <div
            role="tablist"
            aria-label="Subsecciones de Pagos"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-secondary/80 border border-border-subtle"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'pagos'}
              onClick={() => {
                setSubTab('pagos');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'pagos'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <ReceiptText className="w-4 h-4 shrink-0" />
              <span>Pagos</span>
              <span
                className={`text-[11px] tabular-nums font-bold px-1.5 py-0.5 rounded ${
                  subTab === 'pagos'
                    ? 'bg-on-brand/20 text-on-brand'
                    : 'bg-surface text-ink-muted'
                }`}
              >
                {payments.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'pagos-bold'}
              onClick={() => {
                setSubTab('pagos-bold');
                onClearNotice();
                onRefreshBoldPayments();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'pagos-bold'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>Pagos Bold</span>
              <span
                className={`text-[11px] tabular-nums font-bold px-1.5 py-0.5 rounded ${
                  subTab === 'pagos-bold'
                    ? 'bg-on-brand/20 text-on-brand'
                    : boldCounts.approved > 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-surface text-ink-muted'
                }`}
              >
                {boldCounts.approved > 0 ? boldCounts.approved : boldCounts.total}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'registrar-personas'}
              onClick={() => {
                setSubTab('registrar-personas');
                setFormLocalError('');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'registrar-personas'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Registrar personas</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'impuestos-bold'}
              onClick={() => {
                setSubTab('impuestos-bold');
                onClearNotice();
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'impuestos-bold'
                  ? 'bg-brand text-on-brand shadow-xs'
                  : 'text-ink-muted hover:text-brand-dark hover:bg-surface'
              }`}
            >
              <Percent className="w-4 h-4 shrink-0" />
              <span>Impuestos y Bold</span>
              {hasActiveBillingCharges(billingSettings) && (
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    subTab === 'impuestos-bold' ? 'bg-accent' : 'bg-emerald-500'
                  }`}
                />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Pagos Workspace Body */}
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
        {topBanner}

      {/* Global Pagos Feedback Banner */}
      {notice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {notice.type === 'ok' && subTab !== 'pagos' && (
              <button
                type="button"
                onClick={() => setSubTab('pagos')}
                className="text-xs font-bold underline underline-offset-2 cursor-pointer"
              >
                Ver tabla
              </button>
            )}
            <button
              type="button"
              onClick={onClearNotice}
              aria-label="Cerrar notificación"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1: PAGOS (TABLE + FILTERS + INLINE EDIT MODAL)              */}
      {/* =================================================================== */}
      {subTab === 'pagos' && (
        <div className="space-y-5">
          {/* Search, Status Filter & Sort Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por cédula, nombre, referencia, categoría, correo..."
                className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar pagos por estado"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as PaymentFilterKey)}
                className="px-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs font-semibold text-ink focus:outline-none focus:bg-surface focus:border-brand"
              >
                <option value="todos">Estado: Todos ({counts.todos})</option>
                <option value="pagado">Pagaron ({counts.pagado})</option>
                <option value="pendiente">Faltan por pagar ({counts.pendiente})</option>
                <option value="mora">En mora ({counts.mora})</option>
                <option value="sin-fecha">Sin fecha ({counts.sinFecha})</option>
              </select>

              <select
                aria-label="Ordenar pagos"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as PaymentSortKey)}
                className="px-3 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-xs font-semibold text-ink focus:outline-none focus:bg-surface focus:border-brand"
              >
                <option value="recientes">Orden: Más recientes</option>
                <option value="fecha-asc">Fecha límite: Próxima</option>
                <option value="fecha-desc">Fecha límite: Lejana</option>
                <option value="cedula-asc">Cédula: Ascendente</option>
              </select>

              {hasActiveTableFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('todos');
                    setSearchQuery('');
                    setSortBy('recientes');
                  }}
                  className="px-3 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>

          {/* Bulk Selection Bar (appears when 1 or more payments are selected) */}
          {onDeletePaymentsBulk && selectedPaymentItems.length > 0 && (
            <div className="rounded-xl border border-brand/25 bg-brand/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                <span className="font-bold text-brand-dark tabular-nums">
                  {selectedPaymentItems.length} registro(s) seleccionado(s)
                </span>
                <span className="text-ink-muted tabular-nums">
                  · {selectedUniqueUsersCount} usuario(s)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedPaymentItems.length < payments.length && (
                  <button
                    type="button"
                    onClick={selectEveryPayment}
                    className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-brand transition-colors cursor-pointer"
                  >
                    Seleccionar todos ({payments.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedPaymentIds(new Set())}
                  className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  Limpiar selección
                </button>
                <button
                  type="button"
                  disabled={!isFirebaseAdmin || bulkDeletingPayments}
                  onClick={() => setBulkDeleteConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Eliminar seleccionados ({selectedPaymentItems.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Payments Data Table */}
          {loading ? (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center text-sm text-ink-muted">
              Cargando registros de pagos...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center space-y-2">
              <p className="text-sm font-semibold text-ink">
                {payments.length === 0
                  ? 'Aún no hay pagos registrados.'
                  : 'No se encontraron registros con los filtros seleccionados.'}
              </p>
              <p className="text-xs text-ink-muted">
                {payments.length === 0
                  ? 'Usa "Registrar personas" para agregar registros de forma individual o mediante archivo Excel/CSV.'
                  : 'Prueba cambiando el estado o limpiando la búsqueda.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-surface-secondary border-b border-border-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      {onDeletePaymentsBulk && (
                        <th className="py-3 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            aria-label="Seleccionar todos los registros visibles"
                            checked={allFilteredPaymentsSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someFilteredPaymentsSelected;
                            }}
                            onChange={toggleSelectAllFilteredPayments}
                            className="w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="py-3 px-4">Titular y documento</th>
                      <th className="py-3 px-4">Referencia</th>
                      <th className="py-3 px-4">Concepto y detalle</th>
                      <th className="py-3 px-4">Valor</th>
                      <th className="py-3 px-4">Fecha límite</th>
                      <th className="py-3 px-4">Estado</th>
                      <th className="py-3 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs sm:text-sm">
                    {filteredPayments.map((item) => {
                      const boldApproved = isInvoiceBoldApproved(item);
                      const effectivePaid = isEffectivelyPaid(item);
                      const boldInProcess = !effectivePaid && isInvoiceBoldInProcess(item);
                      const overdue = !effectivePaid && !boldInProcess && isPaymentOverdue(item, todayStamp);
                      const noDate = hasNoExpirationDate(item);
                      const isDeletingConfirm = confirmDeleteId === item.id;
                      const isBusy = togglingId === item.id || deletingId === item.id;
                      const isRowSelected = selectedPaymentIds.has(item.id);

                      return (
                        <tr
                          key={item.id}
                          className={`transition-colors ${
                            isRowSelected
                              ? 'bg-brand/5 hover:bg-brand/10'
                              : 'hover:bg-surface-secondary/60'
                          }`}
                        >
                          {onDeletePaymentsBulk && (
                            <td className="py-3.5 pl-4 pr-2 w-10 align-middle">
                              <input
                                type="checkbox"
                                aria-label={`Seleccionar factura ${item.reference} de ${item.cedula}`}
                                checked={isRowSelected}
                                onChange={() => toggleSelectPayment(item.id)}
                                className="w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="py-3.5 px-4 max-w-[230px]">
                            <p className="font-bold text-brand-dark tabular-nums whitespace-nowrap">
                              {formatDocumentTypeLabel(item.documentType)} {item.cedula}
                            </p>
                            {item.holderName && (
                              <p className="text-xs font-semibold text-ink truncate">
                                {item.holderName}
                              </p>
                            )}
                            {(item.holderPhone || item.holderEmail || item.city) && (
                              <p className="text-[11px] text-ink-muted truncate">
                                {[item.holderPhone, item.holderEmail, item.city]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <p className="font-semibold text-ink tabular-nums">{item.reference}</p>
                            {item.paymentMethodManual && (
                              <p className="text-[11px] text-ink-muted">
                                {item.paymentMethodManual}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-ink-muted max-w-[240px]">
                            <p className="text-ink font-medium line-clamp-2">
                              {item.concept || '—'}
                            </p>
                            {(item.category || item.billingPeriod) && (
                              <p className="text-[11px] text-brand font-semibold truncate mt-0.5">
                                {[item.category, item.billingPeriod].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {item.internalNotes && (
                              <p
                                title={item.internalNotes}
                                className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded px-1.5 py-0.5 mt-1 truncate"
                              >
                                Nota: {item.internalNotes}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 tabular-nums whitespace-nowrap">
                            {(() => {
                              const bd = calculateInvoiceBreakdown(
                                item.amount,
                                effectivePaid,
                                billingSettings,
                                undefined,
                                { discountCop: item.discountCop, isOverdue: overdue }
                              );
                              if (!effectivePaid && bd.hasChargesApplied) {
                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-bold text-brand">{bd.totalDisplay}</p>
                                    <p className="text-[11px] font-medium text-ink-muted">
                                      Base {bd.baseDisplay}
                                      {bd.discountCop > 0 ? ` · Desc -${bd.discountDisplay}` : ''}
                                    </p>
                                  </div>
                                );
                              }
                              return (
                                <div className="space-y-0.5">
                                  <span className="font-bold text-brand">
                                    {item.amount || '—'}
                                  </span>
                                  {item.discountCop && item.discountCop > 0 ? (
                                    <p className="text-[11px] font-medium text-emerald-700">
                                      Desc. {formatCopAmount(item.discountCop)}
                                    </p>
                                  ) : null}
                                </div>
                              );
                            })()}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {noDate ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                                <CalendarOff className="w-3.5 h-3.5 shrink-0" />
                                <span>Sin caducidad</span>
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <p
                                  className={`text-xs font-semibold tabular-nums ${
                                    overdue ? 'text-red-700' : 'text-ink'
                                  }`}
                                >
                                  {formatSpanishDate(item.dueDate)}
                                </p>
                                {overdue && (
                                  <p className="text-[11px] font-semibold text-red-600">
                                    Fecha vencida
                                  </p>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {effectivePaid ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>Ya pagada</span>
                                </span>
                                {boldApproved && (
                                  <p className="text-[11px] font-semibold text-emerald-600">
                                    Transacción aprobada vía Bold
                                  </p>
                                )}
                              </div>
                            ) : boldInProcess ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700">
                                  <Clock className="w-4 h-4 shrink-0" />
                                  <span>En espera (Bold)</span>
                                </span>
                                <p className="text-[11px] font-semibold text-sky-600">
                                  Esperando confirmación webhook
                                </p>
                              </div>
                            ) : overdue ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>En mora</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                                <Clock className="w-4 h-4 shrink-0" />
                                <span>Falta por pagar</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {isDeletingConfirm ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleConfirmDelete(item)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {deletingId === item.id ? 'Eliminando...' : 'Confirmar'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleToggleRowStatus(item)}
                                  className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-50 text-xs font-semibold text-ink transition-colors cursor-pointer"
                                >
                                  {item.isPaid ? 'Marcar pendiente' : 'Marcar pagada'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openEditModal(item)}
                                  aria-label={`Editar factura ${item.reference} de cédula ${item.cedula}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-brand text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  aria-label={`Eliminar factura ${item.reference} de cédula ${item.cedula}`}
                                  className="p-1.5 rounded-lg border border-border-subtle hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-2.5 bg-surface-secondary border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span className="tabular-nums">
                  Mostrando {filteredPayments.length} de {payments.length} registro(s)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('registrar-personas');
                    setRegisterMode('lista');
                    onClearNotice();
                  }}
                  className="font-semibold text-brand hover:text-brand-hover hover:underline cursor-pointer"
                >
                  Ir a plantilla / exportar →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1B: PAGOS BOLD (PASARELA + WEBHOOK CONFIRMATIONS)           */}
      {/* =================================================================== */}
      {subTab === 'pagos-bold' && (
        <div className="space-y-5">
          {/* Bold Botón de Pagos Diagnostic Alerts */}
          {boldConfig &&
            (boldConfig.apiScope === 'online_api_only' || boldConfig.buttonReady === false) && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs sm:text-sm text-red-900 space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="font-bold text-red-950">
                      Llaves incompatibles con Botón de Pagos Bold
                    </p>
                    <p className="text-xs leading-relaxed text-red-800">
                      {boldConfig.keyWarning ||
                        'Bold rechazó la llave actual (HTTP 403) porque pertenece a "API de Pagos en Línea" y no al "Botón de pagos". Por eso las sesiones quedan pendientes y el checkout no procesa el pago.'}
                    </p>
                    <ol className="list-decimal list-inside text-xs text-red-900 space-y-0.5 pt-1">
                      <li>
                        Entra a tu panel de <strong>Bold → Integraciones → Botón de pagos</strong>.
                      </li>
                      <li>
                        Copia la <strong>Llave de identidad</strong> (<code>BOLD_API_KEY</code>) y la{' '}
                        <strong>Llave secreta</strong> (<code>BOLD_SECRET_KEY</code>).
                      </li>
                      <li>
                        Actualiza esos secretos en el servidor y en{' '}
                        <strong>GitHub → Settings → Secrets</strong> (<code>BOLD_API_KEY</code>,{' '}
                        <code>BOLD_SECRET_KEY</code>) y vuelve a desplegar.
                      </li>
                    </ol>
                  </div>
                </div>
              </div>
            )}

          {boldConfig?.webhookLooksLikeUrl && !boldConfig.webhookSecretConfigured && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-amber-950">
                  BOLD_WEBHOOK_SECRET contiene una URL y falta la Llave secreta
                </p>
                <p className="text-amber-800 leading-relaxed">
                  Bold Webhooks no genera una llave aparte: verifica las firmas con tu{' '}
                  <strong>Llave secreta</strong> (<code>BOLD_SECRET_KEY</code>) de Botón de pagos.
                  Configura <code>BOLD_SECRET_KEY</code> y no pegues la URL{' '}
                  <code>https://...</code> en <code>BOLD_WEBHOOK_SECRET</code>.
                </p>
              </div>
            </div>
          )}

          {boldConfig && !boldConfig.apiKeyConfigured && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-950">Faltan llaves de Botón de Pagos Bold</p>
                <p className="text-amber-800">
                  Configura <code>BOLD_API_KEY</code> y <code>BOLD_SECRET_KEY</code> desde{' '}
                  <strong>Bold → Integraciones → Botón de pagos</strong>.
                </p>
              </div>
            </div>
          )}

          {boldConfig && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${
                  boldConfig.apiKeyConfigured && boldConfig.buttonReady !== false
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {boldConfig.apiKeyConfigured && boldConfig.buttonReady !== false ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                <span>
                  {boldConfig.apiKeyConfigured && boldConfig.buttonReady !== false
                    ? 'Botón de Pagos listo'
                    : boldConfig.apiScope === 'online_api_only'
                    ? 'Llave de API en Línea (requiere Botón de Pagos)'
                    : 'Botón de Pagos sin configurar'}
                </span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${
                  boldConfig.webhookSecretConfigured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {boldConfig.webhookSecretConfigured ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                <span>
                  {boldConfig.webhookSecretConfigured
                    ? 'Firma Webhook lista (Llave secreta Bold)'
                    : 'Falta Llave secreta para Webhook'}
                </span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${
                  boldConfig.sandboxMode
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-surface-secondary border-border-subtle text-ink'
                }`}
              >
                <span>{boldConfig.sandboxMode ? 'Ambiente: Pruebas (Sandbox)' : 'Ambiente: Producción'}</span>
              </span>
            </div>
          )}

          {/* Official Bold Webhook Endpoint Card */}
          {boldConfig?.webhookUrl && (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary/70 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-brand-dark">
                    <Link2 className="w-4 h-4 text-brand shrink-0" />
                    <span>URL Webhook para Panel Bold (POST · firma HMAC-SHA256)</span>
                  </div>
                  <p className="text-xs font-mono text-ink bg-surface border border-border-subtle rounded-lg px-2.5 py-1.5 break-all select-all">
                    {boldConfig.webhookUrl}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    Registra solo esta URL en tu panel de Bold → Integraciones → Webhooks (Bold no
                    genera una clave aparte para webhooks: firma <code>x-bold-signature</code> con tu{' '}
                    <strong>Llave secreta</strong> de Botón de pagos, o cadena vacía en pruebas) para
                    recibir confirmaciones automáticas (<code>SALE_APPROVED</code>,{' '}
                    <code>SALE_REJECTED</code>, <code>VOID_APPROVED</code>,{' '}
                    <code>VOID_REJECTED</code>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(boldConfig.webhookUrl)
                      .then(() => {
                        setCopiedWebhookUrl(true);
                        window.setTimeout(() => setCopiedWebhookUrl(false), 2200);
                      })
                      .catch(() => {});
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                >
                  {copiedWebhookUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span className="text-emerald-700">Copiada</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-brand" />
                      <span>Copiar URL</span>
                    </>
                  )}
                </button>
              </div>

              {onToggleBoldSandbox && (
                <div className="pt-3 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-[11px] text-ink-muted leading-relaxed">
                    <p className="font-semibold text-ink">Modo pruebas Bold (Sandbox)</p>
                    <p>
                      Actívalo al probar con el ambiente de pruebas de Bold (valida la firma{' '}
                      <code>x-bold-signature</code> con llave vacía <code>&quot;&quot;</code>).
                      Desactívalo en producción.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={boldConfig.sandboxMode}
                    disabled={togglingBoldSandbox}
                    onClick={() => void onToggleBoldSandbox(!boldConfig.sandboxMode)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60 ${
                      boldConfig.sandboxMode
                        ? 'border-amber-500 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-border-subtle bg-surface text-ink hover:bg-surface-secondary'
                    }`}
                  >
                    <span>
                      {togglingBoldSandbox
                        ? 'Guardando...'
                        : boldConfig.sandboxMode
                          ? 'Pruebas activo'
                          : 'Modo producción'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Bold Filter Tabs, Search & Refresh */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  {
                    key: 'todos' as BoldStatusFilterKey,
                    label: 'Todos',
                    count: boldCounts.total,
                    activeClass: 'bg-brand text-on-brand border-brand',
                  },
                  {
                    key: 'APPROVED' as BoldStatusFilterKey,
                    label: 'Confirmados',
                    count: boldCounts.approved,
                    activeClass: 'bg-emerald-700 text-on-brand border-emerald-700',
                  },
                  {
                    key: 'PENDING' as BoldStatusFilterKey,
                    label: 'Pendientes',
                    count: boldCounts.pending,
                    activeClass: 'bg-amber-600 text-on-brand border-amber-600',
                  },
                  {
                    key: 'REJECTED' as BoldStatusFilterKey,
                    label: 'Rechazados / Anulados',
                    count: boldCounts.rejected,
                    activeClass: 'bg-red-700 text-on-brand border-red-700',
                  },
                ] as const
              ).map((tab) => {
                const isActive = boldFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setBoldFilter(tab.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? tab.activeClass
                        : 'border-border-subtle bg-surface text-ink hover:bg-surface-secondary'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`tabular-nums font-bold ${
                        isActive ? 'text-on-brand/90' : 'text-ink-muted'
                      }`}
                    >
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={boldSearch}
                  onChange={(e) => setBoldSearch(e.target.value)}
                  placeholder="Buscar cédula, referencia o ID Bold..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-surface-secondary border border-border-subtle text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
              {onDownloadBoldReport && (
                <button
                  type="button"
                  disabled={filteredBoldPayments.length === 0}
                  onClick={() =>
                    onDownloadBoldReport(
                      filteredBoldPayments,
                      boldFilter === 'todos' ? 'reporte_completo' : boldFilter.toLowerCase()
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-50 text-xs font-semibold text-brand-dark transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4 text-brand shrink-0" />
                  <span>Descargar reporte</span>
                </button>
              )}
              <button
                type="button"
                onClick={onRefreshBoldPayments}
                disabled={loadingBoldPayments}
                aria-label="Actualizar pagos Bold"
                title="Actualizar"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-60 text-ink transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-4 h-4 text-brand ${loadingBoldPayments ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* Bold Bulk Selection Bar */}
          {selectedBoldItems.length > 0 && (
            <div className="rounded-xl border border-brand/25 bg-brand/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs sm:text-sm font-bold text-brand-dark tabular-nums">
                {selectedBoldItems.length} registro(s) Bold seleccionado(s)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {onDownloadBoldReport && (
                  <button
                    type="button"
                    onClick={() => onDownloadBoldReport(selectedBoldItems, 'seleccionados')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-brand-dark transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-brand shrink-0" />
                    <span>Descargar seleccionados</span>
                  </button>
                )}
                {onDeleteBoldPayments && (
                  <button
                    type="button"
                    onClick={() => openBoldDeleteModal(selectedBoldItems)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Eliminar seleccionados ({selectedBoldItems.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBoldIds(new Set())}
                  className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  Limpiar
                </button>
              </div>
            </div>
          )}

          {/* Bold Transactions Table */}
          {loadingBoldPayments && boldPayments.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center text-sm text-ink-muted">
              Cargando transacciones de Bold...
            </div>
          ) : filteredBoldPayments.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary py-12 px-4 text-center space-y-1.5">
              <p className="text-sm font-semibold text-ink">
                {boldPayments.length === 0
                  ? 'Aún no se han registrado pagos en línea con Bold.'
                  : 'No se encontraron transacciones Bold con ese filtro.'}
              </p>
              <p className="text-xs text-ink-muted">
                Cuando un usuario haga clic en «Pagar» en su factura y complete el pago en Bold, la
                confirmación del webhook aparecerá automáticamente aquí.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-surface-secondary border-b border-border-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      {(onDownloadBoldReport || onDeleteBoldPayments) && (
                        <th className="py-3 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            aria-label="Seleccionar todos los registros Bold visibles"
                            checked={allFilteredBoldSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someFilteredBoldSelected;
                            }}
                            onChange={toggleSelectAllFilteredBold}
                            className="w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="py-3 px-4">Fecha</th>
                      <th className="py-3 px-4">Cédula</th>
                      <th className="py-3 px-4">Factura / Concepto</th>
                      <th className="py-3 px-4">ID Bold / Método</th>
                      <th className="py-3 px-4">Valor</th>
                      <th className="py-3 px-4">Estado Webhook</th>
                      <th className="py-3 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs sm:text-sm">
                    {filteredBoldPayments.map((row) => {
                      const isApproved = row.status === 'APPROVED';
                      const isRejected = row.status === 'REJECTED' || row.status === 'VOIDED';
                      const isSyncing = syncingBoldId === row.id;
                      const isRowSelected = selectedBoldIds.has(row.id);
                      const formattedValue =
                        row.amountDisplay ||
                        (row.amountCop > 0
                          ? `$${row.amountCop.toLocaleString('es-CO')} ${row.currency}`
                          : '—');

                      return (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            isRowSelected
                              ? 'bg-brand/5 hover:bg-brand/10'
                              : 'hover:bg-surface-secondary/60'
                          }`}
                        >
                          {(onDownloadBoldReport || onDeleteBoldPayments) && (
                            <td className="py-3.5 pl-4 pr-2 w-10 align-middle">
                              <input
                                type="checkbox"
                                aria-label={`Seleccionar pago Bold ${row.reference || row.id}`}
                                checked={isRowSelected}
                                onChange={() => toggleSelectBold(row.id)}
                                className="w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="py-3.5 px-4 text-xs text-ink-muted whitespace-nowrap tabular-nums">
                            {formatDateTime(row.transactionDate || row.updatedAt || row.createdAt)}
                          </td>

                          <td className="py-3.5 px-4 font-bold text-brand-dark tabular-nums whitespace-nowrap">
                            {row.cedula || '—'}
                          </td>

                          <td className="py-3.5 px-4 max-w-[230px]">
                            <p className="font-semibold text-ink tabular-nums">
                              {row.reference || '—'}
                            </p>
                            {row.concept && (
                              <p className="text-xs text-ink-muted truncate">{row.concept}</p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <p className="font-mono text-xs text-ink">
                              {row.boldPaymentId || row.paymentLinkId}
                            </p>
                            {row.paymentMethod && (
                              <p className="text-[11px] text-ink-muted">
                                {row.paymentMethod}
                                {row.cardBrand ? ` · ${row.cardBrand}` : ''}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 font-bold text-brand tabular-nums whitespace-nowrap">
                            {formattedValue}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {isApproved ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>Aprobado</span>
                              </span>
                            ) : isRejected ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>
                                  {row.status === 'VOIDED' ? 'Anulado' : 'Cancelado / Rechazado'}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                                <Clock className="w-4 h-4 shrink-0" />
                                <span>En espera</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isApproved &&
                                (row.firestoreSynced ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 mr-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Sincronizada</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isSyncing || !isFirebaseAdmin}
                                    onClick={() => void onSyncBoldPayment(row)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                                  >
                                    {isSyncing ? 'Aplicando...' : 'Marcar pagada'}
                                  </button>
                                ))}
                              {onDownloadBoldReport && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onDownloadBoldReport(
                                      [row],
                                      `registro_${row.reference || row.id}`
                                    )
                                  }
                                  aria-label={`Descargar registro Bold ${row.reference || row.id}`}
                                  title="Descargar registro"
                                  className="p-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-brand transition-colors cursor-pointer"
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                              )}
                              {onDeleteBoldPayments && (
                                <button
                                  type="button"
                                  onClick={() => openBoldDeleteModal([row])}
                                  aria-label={`Eliminar registro Bold ${row.reference || row.id}`}
                                  title="Eliminar registro (requiere contraseña y descarga respaldo)"
                                  className="p-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-red-50 text-red-600 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: REGISTRAR PERSONAS (INDIVIDUAL + LISTA CSV INTEGRADA)    */}
      {/* =================================================================== */}
      {subTab === 'registrar-personas' && (
        <div className="space-y-6">
          {/* Mode Switcher: Individual vs Lista CSV */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
            <div>
              <h3 className="text-base font-extrabold text-brand-dark">
                {registerMode === 'individual'
                  ? 'Registro individual de pago'
                  : 'Carga masiva y exportación por lista CSV'}
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                {registerMode === 'individual'
                  ? 'Crea una factura o saldo pendiente para una sola cédula.'
                  : 'Descarga la plantilla oficial, carga hasta 500 registros o exporta tus pagos.'}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Modo de registro de pagos"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-secondary border border-border-subtle self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={registerMode === 'individual'}
                onClick={() => {
                  setRegisterMode('individual');
                  setFormLocalError('');
                  onClearNotice();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  registerMode === 'individual'
                    ? 'bg-surface text-brand-dark shadow-xs'
                    : 'text-ink-muted hover:text-brand-dark'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>Una persona</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={registerMode === 'lista'}
                onClick={() => {
                  setRegisterMode('lista');
                  onClearNotice();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  registerMode === 'lista'
                    ? 'bg-surface text-brand-dark shadow-xs'
                    : 'text-ink-muted hover:text-brand-dark'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Registrar lista</span>
              </button>
            </div>
          </div>

          {registerMode === 'individual' ? (
        <form
          onSubmit={handleCreateSubmit}
          className="max-w-4xl mx-auto space-y-5"
          noValidate
        >
          {formLocalError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formLocalError}</span>
            </div>
          )}

          {/* Section 1: Titular y datos de contacto */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold text-brand tabular-nums">01</span>
                <h4 className="text-sm font-bold text-brand-dark">Titular y datos de contacto</h4>
              </div>
              <span className="text-[11px] text-ink-muted">
                Solo documento y nombre se imprimen en la factura PDF
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-3">
                <label
                  htmlFor="pago-doc-type"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Tipo de doc. *
                </label>
                <select
                  id="pago-doc-type"
                  value={pDocumentType}
                  onChange={(e) => setPDocumentType(e.target.value as DocumentType)}
                  className="w-full px-3 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm font-medium text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                >
                  {VALID_DOCUMENT_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatDocumentTypeLabel(dt)} ({dt})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="pago-cedula"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Número de documento *
                </label>
                <input
                  id="pago-cedula"
                  type="text"
                  inputMode="numeric"
                  value={pCedula}
                  onChange={(e) => setPCedula(e.target.value.replace(/\D/g, '').slice(0, 15))}
                  placeholder="Ej. 1061700001"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="pago-holder-name"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Nombre completo / Razón social{' '}
                  <span className="font-normal text-ink-muted">(PDF)</span>
                </label>
                <input
                  id="pago-holder-name"
                  type="text"
                  maxLength={140}
                  value={pHolderName}
                  onChange={(e) => setPHolderName(e.target.value)}
                  placeholder="Ej. María Camila Gómez"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div>
                <label
                  htmlFor="pago-holder-email"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Correo electrónico{' '}
                  <span className="font-normal text-ink-muted">(solo admin)</span>
                </label>
                <input
                  id="pago-holder-email"
                  type="email"
                  maxLength={160}
                  value={pHolderEmail}
                  onChange={(e) => setPHolderEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pago-holder-phone"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Teléfono / WhatsApp{' '}
                  <span className="font-normal text-ink-muted">(solo admin)</span>
                </label>
                <input
                  id="pago-holder-phone"
                  type="tel"
                  maxLength={40}
                  value={pHolderPhone}
                  onChange={(e) => setPHolderPhone(e.target.value)}
                  placeholder="Ej. 310 555 0101"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pago-city"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Ciudad / Municipio{' '}
                  <span className="font-normal text-ink-muted">(solo admin)</span>
                </label>
                <input
                  id="pago-city"
                  type="text"
                  maxLength={80}
                  value={pCity}
                  onChange={(e) => setPCity(e.target.value)}
                  placeholder="Ej. Popayán"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Referencia, categoría y concepto */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold text-brand tabular-nums">02</span>
                <h4 className="text-sm font-bold text-brand-dark">
                  Referencia, categoría y concepto
                </h4>
              </div>
              <span className="text-[11px] text-ink-muted">Visible en factura impresa</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="pago-referencia" className="text-xs font-semibold text-ink">
                    Referencia de pago *
                  </label>
                  <button
                    type="button"
                    onClick={generateSuggestedReference}
                    className="text-[11px] font-bold text-brand hover:underline cursor-pointer"
                  >
                    Autogenerar
                  </button>
                </div>
                <input
                  id="pago-referencia"
                  type="text"
                  maxLength={60}
                  value={pReference}
                  onChange={(e) => setPReference(e.target.value)}
                  placeholder={`Ej. ${billingSettings.invoicePrefix || 'ULEP-'}2026-001`}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pago-categoria"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Categoría / Programa
                </label>
                <input
                  id="pago-categoria"
                  type="text"
                  list="pago-category-presets"
                  maxLength={80}
                  value={pCategory}
                  onChange={(e) => setPCategory(e.target.value)}
                  placeholder="Ej. Matrícula, Mensualidad..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
                <datalist id="pago-category-presets">
                  {PAYMENT_CATEGORY_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </div>

              <div>
                <label
                  htmlFor="pago-periodo"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Período / Cuota
                </label>
                <input
                  id="pago-periodo"
                  type="text"
                  maxLength={60}
                  value={pBillingPeriod}
                  onChange={(e) => setPBillingPeriod(e.target.value)}
                  placeholder="Ej. Abril 2026 / Cuota 2 de 6"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="pago-concepto"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                Concepto de la factura
              </label>
              <input
                id="pago-concepto"
                type="text"
                maxLength={160}
                value={pConcept}
                onChange={(e) => setPConcept(e.target.value)}
                placeholder="Ej. Cuota de formación / Matrícula diplomado"
                className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
            </div>
          </section>

          {/* Section 3: Valores, descuento, medio de pago y estado */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="text-xs font-extrabold text-brand tabular-nums">03</span>
              <h4 className="text-sm font-bold text-brand-dark">
                Valores, descuento y vencimiento
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="pago-valor"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Valor base (COP)
                </label>
                <input
                  id="pago-valor"
                  type="text"
                  maxLength={40}
                  value={pAmount}
                  onChange={(e) => setPAmount(e.target.value)}
                  placeholder="Ej. $150.000"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pago-descuento"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Descuento / Beca (COP)
                </label>
                <input
                  id="pago-descuento"
                  type="number"
                  min={0}
                  max={100000000}
                  step="1000"
                  value={pDiscountCop}
                  onChange={(e) => setPDiscountCop(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pago-medio"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Medio / Canal de pago
                </label>
                <input
                  id="pago-medio"
                  type="text"
                  list="pago-method-presets"
                  maxLength={60}
                  value={pPaymentMethodManual}
                  onChange={(e) => setPPaymentMethodManual(e.target.value)}
                  placeholder="Ej. Pasarela Bold"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
                <datalist id="pago-method-presets">
                  {PAYMENT_METHOD_PRESETS.map((method) => (
                    <option key={method} value={method} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-semibold text-ink mb-1.5">
                  Estado del pago *
                </span>
                <div className="flex items-center gap-1 p-1 bg-surface-secondary/60 border border-border-subtle rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPIsPaid(false)}
                    className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      !pIsPaid
                        ? 'bg-amber-600 text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Falta por pagar
                  </button>
                  <button
                    type="button"
                    onClick={() => setPIsPaid(true)}
                    className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      pIsPaid
                        ? 'bg-emerald-700 text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Pagado
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="pago-fecha" className="text-xs font-semibold text-ink">
                    Fecha límite de pago
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pNoDueDate}
                      onChange={(e) => {
                        setPNoDueDate(e.target.checked);
                        if (e.target.checked) setPDueDate('');
                      }}
                      className="w-3.5 h-3.5 rounded border-border-subtle accent-brand"
                    />
                    <span>Sin fecha límite</span>
                  </label>
                </div>
                <input
                  id="pago-fecha"
                  type="date"
                  disabled={pNoDueDate}
                  value={pDueDate}
                  onChange={(e) => setPDueDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink disabled:bg-surface-secondary disabled:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            {!pIsPaid &&
              (() => {
                const preview = calculateInvoiceBreakdown(
                  pAmount,
                  false,
                  billingSettings,
                  undefined,
                  { discountCop: clampCopAmount(pDiscountCop) }
                );
                if (!preview.hasChargesApplied || preview.baseCop <= 0) return null;
                return (
                  <div className="rounded-xl bg-surface-secondary/70 border border-border-subtle px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-muted">
                      Vista previa en factura (Base {preview.baseDisplay}
                      {preview.discountCop > 0 ? ` − Desc ${preview.discountDisplay}` : ''}
                      {preview.taxCop > 0 ? ` + ${billingSettings.taxLabel} ${preview.taxDisplay}` : ''}
                      {preview.secondaryTaxCop > 0
                        ? ` + ${billingSettings.secondaryTaxLabel || 'Cargo'} ${preview.secondaryTaxDisplay}`
                        : ''}
                      {preview.boldFeeChargedToPayerCop > 0
                        ? ` + Bold ${preview.boldFeeChargedToPayerDisplay}`
                        : ''}
                      ):
                    </span>
                    <span className="font-extrabold text-brand tabular-nums">
                      Total {preview.totalDisplay}
                    </span>
                  </div>
                );
              })()}
          </section>

          {/* Section 4: Observaciones internas (Admin only) */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold text-brand tabular-nums">04</span>
                <h4 className="text-sm font-bold text-brand-dark">
                  Observaciones internas
                </h4>
              </div>
              <span className="text-[11px] font-semibold text-amber-800">
                Exclusivo del panel admin · Nunca se imprime en la factura
              </span>
            </div>

            <textarea
              id="pago-notas-internas"
              rows={2}
              maxLength={400}
              value={pInternalNotes}
              onChange={(e) => setPInternalNotes(e.target.value)}
              placeholder="Ej. Acuerdo de pago, número de comprobante bancario, seguimiento telefónico..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
            />
          </section>

          {/* Actions Bar */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={resetCreateForm}
              className="px-4 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-sm font-semibold transition-colors cursor-pointer"
            >
              Limpiar campos
            </button>

            <button
              type="submit"
              disabled={savingNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{savingNew ? 'Guardando...' : 'Registrar persona'}</span>
            </button>
          </div>
        </form>
          ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Card 1: Download CSV Template */}
          <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-brand shrink-0" />
                <div>
                  <h4 className="text-base font-bold text-brand-dark">1. Descargar plantilla</h4>
                  <p className="text-xs text-ink-muted">plantilla_pagos_ulep.csv</p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Usa esta plantilla oficial para llenar múltiples registros desde Excel o Google
                Sheets antes de subirlos. También acepta archivos anteriores de 6 columnas.
              </p>

              <div className="rounded-xl bg-surface border border-border-subtle p-3.5 text-xs space-y-1.5 text-ink-muted">
                <p className="font-semibold text-brand-dark">Columnas principales:</p>
                <p>
                  <strong className="text-ink">cedula</strong> y{' '}
                  <strong className="text-ink">referencia</strong>: obligatorias
                </p>
                <p>
                  <strong className="text-ink">tipo_documento</strong>,{' '}
                  <strong className="text-ink">nombre_titular</strong>,{' '}
                  <strong className="text-ink">categoria</strong>,{' '}
                  <strong className="text-ink">periodo</strong>,{' '}
                  <strong className="text-ink">descuento_cop</strong> y{' '}
                  <strong className="text-ink">medio_pago</strong>: opcionales (impresos si aplican)
                </p>
                <p>
                  <strong className="text-ink">correo</strong>,{' '}
                  <strong className="text-ink">telefono</strong>,{' '}
                  <strong className="text-ink">ciudad</strong> y{' '}
                  <strong className="text-ink">notas_internas</strong>: solo panel admin
                </p>
                <p>
                  <strong className="text-ink">pagado</strong>: <code>SI</code> o <code>NO</code> ·{' '}
                  <strong className="text-ink">fecha_limite</strong>: <code>AAAA-MM-DD</code>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDownloadTemplate}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Descargar plantilla CSV</span>
            </button>
          </div>

          {/* Card 2: Upload Any Excel Workbook, CSV, or External Google Drive Link */}
          <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <Upload className="w-5 h-5 text-brand shrink-0" />
                <div>
                  <h4 className="text-base font-bold text-brand-dark">
                    2. Subir libro Excel o Drive
                  </h4>
                  <p className="text-xs text-ink-muted">Hasta 500 registros · máx. 10 MB</p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Carga cualquier formato de libro de Excel o CSV desde tu equipo, o importa
                directamente desde un enlace externo de Google Drive o Google Sheets.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept={EXCEL_FILE_ACCEPT}
                onChange={handleFileInputChange}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDropFile}
                onClick={() => !importing && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !importing) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-brand bg-brand/5'
                    : 'border-border-subtle bg-surface hover:border-brand/60'
                }`}
              >
                <FileSpreadsheet className="w-6 h-6 text-brand mx-auto mb-2" />
                <p className="text-xs font-bold text-ink">
                  {importing
                    ? 'Procesando y subiendo registros...'
                    : 'Arrastra cualquier libro Excel o CSV aquí'}
                </p>
                <p className="text-[11px] text-ink-muted mt-1">
                  Compatible con .xlsx, .xls, .xlsm, .xlsb, .ods, .csv y .tsv
                </p>
              </div>

              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{importing ? 'Subiendo registros...' : 'Seleccionar libro Excel / CSV'}</span>
              </button>
            </div>

            {onImportDriveUrl && (
              <form
                onSubmit={handleDriveUrlSubmit}
                className="pt-4 border-t border-border-subtle space-y-2.5"
                noValidate
              >
                <label
                  htmlFor="bulk-drive-url-input"
                  className="flex items-center gap-1.5 text-xs font-bold text-brand-dark"
                >
                  <Link2 className="w-4 h-4 text-brand shrink-0" />
                  <span>O importar desde enlace externo de Google Drive</span>
                </label>
                <input
                  id="bulk-drive-url-input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  value={driveUrlInput}
                  onChange={(e) => {
                    setDriveUrlInput(e.target.value);
                    if (driveUrlError) setDriveUrlError('');
                  }}
                  disabled={importing}
                  placeholder="https://drive.google.com/file/d/... o Google Sheets"
                  className="w-full px-3 py-2 rounded-lg bg-surface border border-border-subtle text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-brand"
                />
                {driveUrlError && (
                  <p role="alert" className="text-[11px] font-medium text-red-700">
                    {driveUrlError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={importing || !driveUrlInput.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-brand/30 bg-surface hover:bg-brand/5 disabled:opacity-50 text-brand-dark text-xs font-bold transition-colors cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5 text-brand shrink-0" />
                  <span>{importing ? 'Importando desde Drive...' : 'Cargar desde Google Drive'}</span>
                </button>
                <p className="text-[11px] text-ink-muted leading-snug">
                  Comparte el libro en Drive como <strong>Cualquier persona con el enlace</strong>{' '}
                  (Lector).
                </p>
              </form>
            )}
          </div>

          {/* Card 3: Export Payments CSV */}
          <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <Download className="w-5 h-5 text-brand shrink-0" />
                <div>
                  <h4 className="text-base font-bold text-brand-dark">3. Exportar registros</h4>
                  <p className="text-xs text-ink-muted tabular-nums">
                    {payments.length} registro(s) en total
                  </p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Descarga un reporte CSV completo con titulares, contacto, categorías, descuentos y
                notas internas del grupo que elijas.
              </p>

              <div className="space-y-2">
                <label
                  htmlFor="export-filter-select"
                  className="block text-xs font-semibold text-ink"
                >
                  Grupo a exportar
                </label>
                <select
                  id="export-filter-select"
                  value={exportFilter}
                  onChange={(e) => setExportFilter(e.target.value as PaymentFilterKey)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-xs sm:text-sm font-medium text-ink focus:outline-none focus:border-brand"
                >
                  <option value="todos">Todos los pagos ({counts.todos})</option>
                  <option value="pagado">Solo quienes pagaron ({counts.pagado})</option>
                  <option value="pendiente">Faltan por pagar ({counts.pendiente})</option>
                  <option value="mora">Solo en mora ({counts.mora})</option>
                  <option value="sin-fecha">Sin fecha de caducidad ({counts.sinFecha})</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={exportRows.length === 0}
              onClick={() => onExportCsv(exportRows, exportFilter)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-brand bg-surface hover:bg-brand hover:text-on-brand disabled:opacity-50 disabled:hover:bg-surface disabled:hover:text-brand text-brand text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar CSV ({exportRows.length})</span>
            </button>
          </div>
        </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: IMPUESTOS Y COBROS DE BOLD (GLOBAL PARA NO PAGAS)        */}
      {/* =================================================================== */}
      {subTab === 'impuestos-bold' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingBillingCfg(true);
            try {
              await onSaveBillingSettings({
                taxLabel: cfgTaxLabel.trim() || 'Impuesto',
                taxPercent: clampPercent(cfgTaxPercent),
                taxFixedCop: clampCopAmount(cfgTaxFixed),
                secondaryTaxLabel: cfgSecTaxLabel.trim().slice(0, 40),
                secondaryTaxPercent: clampPercent(cfgSecTaxPercent),
                secondaryTaxFixedCop: clampCopAmount(cfgSecTaxFixed),
                taxRegime: cfgTaxRegime.trim().slice(0, 120) || 'Entidad Sin Ánimo de Lucro',
                lateFeePercent: clampPercent(cfgLateFeePercent),
                lateFeeFixedCop: clampCopAmount(cfgLateFeeFixed),
                roundingStepCop: sanitizeRoundingStep(cfgRoundingStep),
                boldFeeLabel: cfgBoldFeeLabel.trim().slice(0, 50) || 'Cobro pasarela Bold',
                boldPercent: clampPercent(cfgBoldPercent),
                boldFixedCop: clampCopAmount(cfgBoldFixed),
                boldPassFeeToPayer: cfgBoldPassFeeToPayer,
                boldMinAmountCop: clampCopAmount(cfgBoldMinAmount),
                boldAllowedMethods: cfgBoldAllowedMethods.trim().slice(0, 140),
                invoicePrefix: cfgInvoicePrefix.trim().slice(0, 20),
                invoiceFooterNote: cfgInvoiceFooterNote.trim().slice(0, 240),
                showBreakdownOnPdf: cfgShowBreakdownOnPdf,
                boldPublicApiKey: cfgBoldPublicApiKey.trim(),
              });
            } finally {
              setSavingBillingCfg(false);
            }
          }}
          className="max-w-4xl mx-auto space-y-5"
          noValidate
        >
          {/* Section 1: Impuesto principal y régimen tributario */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold text-brand tabular-nums">01</span>
                <div>
                  <h4 className="text-sm font-bold text-brand-dark">
                    Impuesto principal y régimen fiscal
                  </h4>
                  <p className="text-xs text-ink-muted">
                    Se calcula automáticamente sobre el valor neto de cada factura pendiente.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="cfg-tax-label"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Nombre del impuesto
                </label>
                <input
                  id="cfg-tax-label"
                  type="text"
                  maxLength={40}
                  value={cfgTaxLabel}
                  onChange={(e) => setCfgTaxLabel(e.target.value)}
                  placeholder="Ej. IVA"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-tax-percent"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Porcentaje (%)
                </label>
                <input
                  id="cfg-tax-percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cfgTaxPercent}
                  onChange={(e) => setCfgTaxPercent(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-tax-fixed"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Valor fijo adicional (COP)
                </label>
                <input
                  id="cfg-tax-fixed"
                  type="number"
                  min={0}
                  max={100000000}
                  step="100"
                  value={cfgTaxFixed}
                  onChange={(e) => setCfgTaxFixed(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cfg-tax-regime"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                Leyenda de régimen tributario{' '}
                <span className="font-normal text-ink-muted">(impresa junto al NIT en PDF)</span>
              </label>
              <input
                id="cfg-tax-regime"
                type="text"
                maxLength={120}
                value={cfgTaxRegime}
                onChange={(e) => setCfgTaxRegime(e.target.value)}
                placeholder="Ej. Entidad Sin Ánimo de Lucro · No responsable de IVA"
                className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
            </div>
          </section>

          {/* Section 2: Segundo impuesto / cargo, mora y redondeo */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="text-xs font-extrabold text-brand tabular-nums">02</span>
              <div>
                <h4 className="text-sm font-bold text-brand-dark">
                  Segundo cargo, recargo por mora y redondeo
                </h4>
                <p className="text-xs text-ink-muted">
                  Opcional: agrega estampilla/seguro adicional, interés por mora para vencidas y
                  redondeo automático.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="cfg-sec-tax-label"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Segundo impuesto / cargo
                </label>
                <input
                  id="cfg-sec-tax-label"
                  type="text"
                  maxLength={40}
                  value={cfgSecTaxLabel}
                  onChange={(e) => setCfgSecTaxLabel(e.target.value)}
                  placeholder="Ej. Estampilla / Seguro"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-sec-tax-percent"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Porcentaje 2.º cargo (%)
                </label>
                <input
                  id="cfg-sec-tax-percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cfgSecTaxPercent}
                  onChange={(e) => setCfgSecTaxPercent(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-sec-tax-fixed"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Fijo 2.º cargo (COP)
                </label>
                <input
                  id="cfg-sec-tax-fixed"
                  type="number"
                  min={0}
                  max={100000000}
                  step="100"
                  value={cfgSecTaxFixed}
                  onChange={(e) => setCfgSecTaxFixed(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-border-subtle/70">
              <div>
                <label
                  htmlFor="cfg-late-percent"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Recargo por mora (%)
                </label>
                <input
                  id="cfg-late-percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cfgLateFeePercent}
                  onChange={(e) => setCfgLateFeePercent(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-late-fixed"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Recargo fijo por mora (COP)
                </label>
                <input
                  id="cfg-late-fixed"
                  type="number"
                  min={0}
                  max={100000000}
                  step="100"
                  value={cfgLateFeeFixed}
                  onChange={(e) => setCfgLateFeeFixed(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-rounding-step"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Redondeo del total (COP)
                </label>
                <select
                  id="cfg-rounding-step"
                  value={cfgRoundingStep}
                  onChange={(e) => setCfgRoundingStep(sanitizeRoundingStep(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                >
                  {VALID_ROUNDING_STEPS.map((step) => (
                    <option key={step} value={step}>
                      {step === 0 ? 'Sin redondeo' : `Redondear a ${formatCopAmount(step)}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Section 3: Pasarela Bold y medios de pago */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="text-xs font-extrabold text-brand tabular-nums">03</span>
              <div>
                <h4 className="text-sm font-bold text-brand-dark">
                  Pasarela Bold, comisiones y medios
                </h4>
                <p className="text-xs text-ink-muted">
                  Define la comisión Bold, quién la asume, montos mínimos y llave pública.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="cfg-bold-label"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Etiqueta en factura
                </label>
                <input
                  id="cfg-bold-label"
                  type="text"
                  maxLength={50}
                  value={cfgBoldFeeLabel}
                  onChange={(e) => setCfgBoldFeeLabel(e.target.value)}
                  placeholder="Cobro pasarela Bold"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-bold-percent"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Comisión Bold (%)
                </label>
                <input
                  id="cfg-bold-percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cfgBoldPercent}
                  onChange={(e) => setCfgBoldPercent(e.target.value)}
                  placeholder="Ej. 2.99"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-bold-fixed"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Tarifa fija Bold (COP)
                </label>
                <input
                  id="cfg-bold-fixed"
                  type="number"
                  min={0}
                  max={100000000}
                  step="100"
                  value={cfgBoldFixed}
                  onChange={(e) => setCfgBoldFixed(e.target.value)}
                  placeholder="Ej. 900"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-5">
                <span className="block text-xs font-semibold text-ink mb-1.5">
                  ¿Quién asume la comisión Bold?
                </span>
                <div className="flex items-center gap-1 p-1 bg-surface-secondary/60 border border-border-subtle rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCfgBoldPassFeeToPayer(true)}
                    className={`flex-1 py-2 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      cfgBoldPassFeeToPayer
                        ? 'bg-brand text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Sumar al usuario
                  </button>
                  <button
                    type="button"
                    onClick={() => setCfgBoldPassFeeToPayer(false)}
                    className={`flex-1 py-2 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      !cfgBoldPassFeeToPayer
                        ? 'bg-brand text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Asume Fundación
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="cfg-bold-min"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Mínimo Bold (COP)
                </label>
                <input
                  id="cfg-bold-min"
                  type="number"
                  min={0}
                  max={100000000}
                  step="500"
                  value={cfgBoldMinAmount}
                  onChange={(e) => setCfgBoldMinAmount(e.target.value)}
                  placeholder="1000"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="cfg-bold-methods"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Medios habilitados{' '}
                  <span className="font-normal text-ink-muted">(solo admin)</span>
                </label>
                <input
                  id="cfg-bold-methods"
                  type="text"
                  maxLength={140}
                  value={cfgBoldAllowedMethods}
                  onChange={(e) => setCfgBoldAllowedMethods(e.target.value)}
                  placeholder="PSE, Tarjetas, Nequi..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-border-subtle space-y-1.5">
              <label
                htmlFor="cfg-bold-public-key"
                className="block text-xs font-semibold text-ink"
              >
                Llave de identidad pública de Bold (para pagos y donaciones sin servidor externo)
              </label>
              <input
                id="cfg-bold-public-key"
                type="text"
                maxLength={80}
                autoComplete="off"
                spellCheck={false}
                value={cfgBoldPublicApiKey}
                onChange={(e) => setCfgBoldPublicApiKey(e.target.value)}
                placeholder="Pega aquí tu Llave de identidad pública (~43 caracteres)"
                className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-xs sm:text-sm font-mono text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Solo pega la <strong>Llave de identidad</strong> pública (~43 caracteres de Panel
                Bold → Integraciones). Nunca pegues tu Llave secreta (22 caracteres) aquí.
              </p>
            </div>
          </section>

          {/* Section 4: Formato de impresión PDF y prefijo */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-extrabold text-brand tabular-nums">04</span>
                <div>
                  <h4 className="text-sm font-bold text-brand-dark">
                    Opciones de factura impresa (PDF) y referencias
                  </h4>
                  <p className="text-xs text-ink-muted">
                    Controla qué información esencial aparece en el comprobante PDF descargable.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-4">
                <label
                  htmlFor="cfg-invoice-prefix"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Prefijo sugerido de referencia
                </label>
                <input
                  id="cfg-invoice-prefix"
                  type="text"
                  maxLength={20}
                  value={cfgInvoicePrefix}
                  onChange={(e) => setCfgInvoicePrefix(e.target.value)}
                  placeholder="Ej. ULEP-"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm font-mono text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div className="sm:col-span-8">
                <span className="block text-xs font-semibold text-ink mb-1.5">
                  Detalle de liquidación en PDF impreso
                </span>
                <div className="flex items-center gap-1 p-1 bg-surface-secondary/60 border border-border-subtle rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCfgShowBreakdownOnPdf(true)}
                    className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      cfgShowBreakdownOnPdf
                        ? 'bg-brand text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Mostrar desglose (impuestos / descuento / Bold)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCfgShowBreakdownOnPdf(false)}
                    className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      !cfgShowBreakdownOnPdf
                        ? 'bg-brand text-on-brand'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Solo concepto y total final
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="cfg-footer-note"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                Nota adicional en constancia de la factura PDF{' '}
                <span className="font-normal text-ink-muted">(opcional, máx. 240 caracteres)</span>
              </label>
              <textarea
                id="cfg-footer-note"
                rows={2}
                maxLength={240}
                value={cfgInvoiceFooterNote}
                onChange={(e) => setCfgInvoiceFooterNote(e.target.value)}
                placeholder="Ej. Conserva este comprobante para trámites académicos y de paz y salvo."
                className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
              />
            </div>
          </section>

          {/* Section 5: Simulación en tiempo real y alcance */}
          {(() => {
            const draftSettings: BillingSettings = {
              taxLabel: cfgTaxLabel.trim() || 'Impuesto',
              taxPercent: clampPercent(cfgTaxPercent),
              taxFixedCop: clampCopAmount(cfgTaxFixed),
              secondaryTaxLabel: cfgSecTaxLabel.trim(),
              secondaryTaxPercent: clampPercent(cfgSecTaxPercent),
              secondaryTaxFixedCop: clampCopAmount(cfgSecTaxFixed),
              taxRegime: cfgTaxRegime.trim() || 'Entidad Sin Ánimo de Lucro',
              lateFeePercent: clampPercent(cfgLateFeePercent),
              lateFeeFixedCop: clampCopAmount(cfgLateFeeFixed),
              roundingStepCop: sanitizeRoundingStep(cfgRoundingStep),
              boldFeeLabel: cfgBoldFeeLabel.trim() || 'Cobro pasarela Bold',
              boldPercent: clampPercent(cfgBoldPercent),
              boldFixedCop: clampCopAmount(cfgBoldFixed),
              boldPassFeeToPayer: cfgBoldPassFeeToPayer,
              boldMinAmountCop: clampCopAmount(cfgBoldMinAmount),
              applyToUnpaidOnly: true,
            };
            const sim = calculateInvoiceBreakdown(cfgSampleBase, false, draftSettings, undefined, {
              discountCop: clampCopAmount(cfgSampleDiscount),
              isOverdue: cfgSampleOverdue,
            });
            return (
              <section className="rounded-2xl border border-border-subtle bg-surface-secondary/60 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-border-subtle">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-extrabold text-brand tabular-nums">05</span>
                    <h4 className="text-sm font-bold text-brand-dark">
                      Simulador en vivo y alcance
                    </h4>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="cfg-sample-base" className="font-medium text-ink-muted">
                        Base:
                      </label>
                      <input
                        id="cfg-sample-base"
                        type="number"
                        min={0}
                        step="1000"
                        value={cfgSampleBase}
                        onChange={(e) => setCfgSampleBase(e.target.value)}
                        className="w-28 px-2.5 py-1.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-ink tabular-nums focus:outline-none focus:border-brand"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="cfg-sample-discount" className="font-medium text-ink-muted">
                        Desc.:
                      </label>
                      <input
                        id="cfg-sample-discount"
                        type="number"
                        min={0}
                        step="1000"
                        value={cfgSampleDiscount}
                        onChange={(e) => setCfgSampleDiscount(e.target.value)}
                        className="w-24 px-2.5 py-1.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-ink tabular-nums focus:outline-none focus:border-brand"
                      />
                    </div>
                    <label className="inline-flex items-center gap-1.5 font-medium text-ink-muted cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={cfgSampleOverdue}
                        onChange={(e) => setCfgSampleOverdue(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-border-subtle accent-brand"
                      />
                      <span>Simular mora</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border-subtle bg-surface p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>Valor base</span>
                      <span className="font-semibold text-ink tabular-nums">{sim.baseDisplay}</span>
                    </div>
                    {sim.discountCop > 0 && (
                      <div className="flex items-center justify-between text-emerald-700">
                        <span>Descuento / Beca</span>
                        <span className="font-semibold tabular-nums">-{sim.discountDisplay}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>
                        {draftSettings.taxLabel}
                        {draftSettings.taxPercent > 0 ? ` (${draftSettings.taxPercent}%)` : ''}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">{sim.taxDisplay}</span>
                    </div>
                    {(sim.secondaryTaxCop > 0 || draftSettings.secondaryTaxLabel) && (
                      <div className="flex items-center justify-between text-ink-muted">
                        <span>
                          {draftSettings.secondaryTaxLabel || 'Segundo cargo'}
                          {(draftSettings.secondaryTaxPercent ?? 0) > 0
                            ? ` (${draftSettings.secondaryTaxPercent}%)`
                            : ''}
                        </span>
                        <span className="font-semibold text-ink tabular-nums">
                          {sim.secondaryTaxDisplay}
                        </span>
                      </div>
                    )}
                    {sim.lateFeeCop > 0 && (
                      <div className="flex items-center justify-between text-red-700">
                        <span>Recargo por mora</span>
                        <span className="font-semibold tabular-nums">{sim.lateFeeDisplay}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>
                        {draftSettings.boldFeeLabel}
                        {draftSettings.boldPercent > 0 ? ` (${draftSettings.boldPercent}%)` : ''}
                        {!cfgBoldPassFeeToPayer ? ' (asumido)' : ''}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {cfgBoldPassFeeToPayer
                          ? sim.boldFeeChargedToPayerDisplay
                          : `$0 (${sim.boldFeeDisplay})`}
                      </span>
                    </div>
                    {sim.roundingDeltaCop > 0 && (
                      <div className="flex items-center justify-between text-ink-muted">
                        <span>Ajuste por redondeo</span>
                        <span className="font-semibold text-ink tabular-nums">
                          +{formatCopAmount(sim.roundingDeltaCop)}
                        </span>
                      </div>
                    )}
                    <div className="pt-2 border-t border-dashed border-border-subtle flex items-center justify-between text-sm">
                      <span className="font-bold text-brand-dark">Total en factura</span>
                      <span className="font-extrabold text-brand tabular-nums">
                        {sim.totalDisplay}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-emerald-800 pt-1">
                      <span className="font-semibold">Neto estimado Fundación ULEP</span>
                      <span className="font-bold tabular-nums">{sim.netReceivedDisplay}</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-subtle bg-surface p-4 flex flex-col justify-center space-y-2.5 text-xs">
                    <div className="flex items-start gap-2">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="text-ink">
                        <strong className="font-bold tabular-nums">{counts.pendiente}</strong>{' '}
                        factura(s) pendiente(s) se actualizarán automáticamente con estas reglas.
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <p className="text-ink-muted">
                        <strong className="font-bold text-ink tabular-nums">
                          {counts.pagado}
                        </strong>{' '}
                        factura(s) ya pagada(s) permanecen congeladas sin cambios.
                      </p>
                    </div>
                    {counts.mora > 0 && (
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <p className="text-ink-muted">
                          <strong className="font-bold text-red-700 tabular-nums">
                            {counts.mora}
                          </strong>{' '}
                          factura(s) en mora recibirán el recargo por mora si está activo.
                        </p>
                      </div>
                    )}
                    {billingSettings.updatedAt && (
                      <p className="text-[11px] text-ink-muted pt-1 border-t border-border-subtle">
                        Último ajuste: {formatDateTime(billingSettings.updatedAt)} ·{' '}
                        {billingSettings.taxLabel} {billingSettings.taxPercent}% +{' '}
                        {formatCopAmount(billingSettings.taxFixedCop)} · Bold{' '}
                        {billingSettings.boldPercent}% +{' '}
                        {formatCopAmount(billingSettings.boldFixedCop)}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Save / Reset Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={savingBillingCfg}
              onClick={() => {
                setCfgTaxLabel('Impuesto');
                setCfgTaxPercent('0');
                setCfgTaxFixed('0');
                setCfgSecTaxLabel('');
                setCfgSecTaxPercent('0');
                setCfgSecTaxFixed('0');
                setCfgLateFeePercent('0');
                setCfgLateFeeFixed('0');
                setCfgRoundingStep(0);
                setCfgBoldPercent('0');
                setCfgBoldFixed('0');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-sm font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Dejar cargos en $0</span>
            </button>

            <button
              type="submit"
              disabled={savingBillingCfg || !isFirebaseAdmin}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingBillingCfg ? 'Guardando...' : 'Guardar configuración'}</span>
            </button>
          </div>
        </form>
      )}


      </div>

      {/* =================================================================== */}
      {/* IN-PLACE EDIT MODAL FOR PAYMENT ROW                                 */}
      {/* =================================================================== */}
      {editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Editar pago cédula ${editingItem.cedula}`}
          className="fixed inset-0 z-[60] bg-brand-dark/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-border-subtle bg-surface shadow-xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 bg-surface-secondary border-b border-border-subtle flex items-center justify-between gap-3 shrink-0">
              <div>
                <p className="text-xs font-semibold text-brand tabular-nums">
                  {formatDocumentTypeLabel(editDocumentType)} {editingItem.cedula}
                </p>
                <h4 className="text-base font-extrabold text-brand-dark">
                  Editar registro de pago
                </h4>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                aria-label="Cerrar edición"
                className="p-1.5 rounded-lg text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleEditSubmit}
              className="p-5 space-y-4 overflow-y-auto"
              noValidate
            >
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Titular y contacto */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-3">
                  <label
                    htmlFor="edit-pago-doc-type"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Tipo doc.
                  </label>
                  <select
                    id="edit-pago-doc-type"
                    value={editDocumentType}
                    onChange={(e) => setEditDocumentType(e.target.value as DocumentType)}
                    className="w-full px-3 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  >
                    {VALID_DOCUMENT_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {formatDocumentTypeLabel(dt)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-9">
                  <label
                    htmlFor="edit-pago-holder-name"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Nombre del titular <span className="font-normal text-ink-muted">(PDF)</span>
                  </label>
                  <input
                    id="edit-pago-holder-name"
                    type="text"
                    maxLength={140}
                    value={editHolderName}
                    onChange={(e) => setEditHolderName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="edit-pago-email"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Correo <span className="font-normal text-ink-muted">(admin)</span>
                  </label>
                  <input
                    id="edit-pago-email"
                    type="email"
                    maxLength={160}
                    value={editHolderEmail}
                    onChange={(e) => setEditHolderEmail(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-pago-phone"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Teléfono <span className="font-normal text-ink-muted">(admin)</span>
                  </label>
                  <input
                    id="edit-pago-phone"
                    type="tel"
                    maxLength={40}
                    value={editHolderPhone}
                    onChange={(e) => setEditHolderPhone(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-pago-city"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Ciudad <span className="font-normal text-ink-muted">(admin)</span>
                  </label>
                  <input
                    id="edit-pago-city"
                    type="text"
                    maxLength={80}
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              {/* Factura y valores */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-border-subtle/70">
                <div>
                  <label
                    htmlFor="edit-pago-referencia"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Referencia *
                  </label>
                  <input
                    id="edit-pago-referencia"
                    type="text"
                    maxLength={60}
                    value={editReference}
                    onChange={(e) => setEditReference(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-pago-valor"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Valor base
                  </label>
                  <input
                    id="edit-pago-valor"
                    type="text"
                    maxLength={40}
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:border-brand"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-pago-descuento"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Descuento (COP)
                  </label>
                  <input
                    id="edit-pago-descuento"
                    type="number"
                    min={0}
                    max={100000000}
                    step="1000"
                    value={editDiscountCop}
                    onChange={(e) => setEditDiscountCop(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="edit-pago-category"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Categoría / Programa
                  </label>
                  <input
                    id="edit-pago-category"
                    type="text"
                    list="pago-category-presets"
                    maxLength={80}
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-pago-period"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Período / Cuota
                  </label>
                  <input
                    id="edit-pago-period"
                    type="text"
                    maxLength={60}
                    value={editBillingPeriod}
                    onChange={(e) => setEditBillingPeriod(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-pago-method"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Medio de pago
                  </label>
                  <input
                    id="edit-pago-method"
                    type="text"
                    list="pago-method-presets"
                    maxLength={60}
                    value={editPaymentMethodManual}
                    onChange={(e) => setEditPaymentMethodManual(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-pago-concepto"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Concepto
                </label>
                <input
                  id="edit-pago-concepto"
                  type="text"
                  maxLength={160}
                  value={editConcept}
                  onChange={(e) => setEditConcept(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <span className="block text-xs font-semibold text-ink mb-1.5">
                    Estado del pago *
                  </span>
                  <div className="flex items-center gap-1 p-1 bg-surface-secondary border border-border-subtle rounded-lg">
                    <button
                      type="button"
                      onClick={() => setEditIsPaid(false)}
                      className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        !editIsPaid
                          ? 'bg-amber-600 text-on-brand'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      Falta por pagar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditIsPaid(true)}
                      className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        editIsPaid
                          ? 'bg-emerald-700 text-on-brand'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      Pagado
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="edit-pago-fecha" className="text-xs font-semibold text-ink">
                      Fecha límite
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editNoDueDate}
                        onChange={(e) => {
                          setEditNoDueDate(e.target.checked);
                          if (e.target.checked) setEditDueDate('');
                        }}
                        className="w-3.5 h-3.5 rounded border-border-subtle accent-brand"
                      />
                      <span>Sin caducidad</span>
                    </label>
                  </div>
                  <input
                    id="edit-pago-fecha"
                    type="date"
                    disabled={editNoDueDate}
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink disabled:bg-surface-secondary disabled:text-ink-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-pago-notes"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Observaciones internas{' '}
                  <span className="font-normal text-amber-800">(solo admin · no se imprime)</span>
                </label>
                <textarea
                  id="edit-pago-notes"
                  rows={2}
                  maxLength={400}
                  value={editInternalNotes}
                  onChange={(e) => setEditInternalNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand resize-y"
                />
              </div>

              <div className="pt-3 border-t border-border-subtle flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={closeEditModal}
                  className="px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-5 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-on-brand text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  {editSaving ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* BULK DELETE PAYMENTS CONFIRMATION MODAL                             */}
      {/* =================================================================== */}
      {bulkDeleteConfirmOpen && selectedPaymentItems.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-payments-title"
          onClick={() => !bulkDeletingPayments && setBulkDeleteConfirmOpen(false)}
          className="fixed inset-0 z-[10000] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-red-600 shrink-0" />
                <h3
                  id="bulk-delete-payments-title"
                  className="text-base font-extrabold text-brand-dark"
                >
                  Eliminar registros masivamente
                </h3>
              </div>
              <button
                type="button"
                disabled={bulkDeletingPayments}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                aria-label="Cerrar ventana"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-ink leading-relaxed">
                Estás a punto de eliminar permanentemente{' '}
                <strong className="text-red-700">{selectedPaymentItems.length} registro(s)</strong>{' '}
                correspondientes a{' '}
                <strong className="text-brand-dark">{selectedUniqueUsersCount} usuario(s)</strong>.
                Esta acción no se puede deshacer.
              </p>

              <div className="rounded-xl border border-border-subtle bg-surface-secondary p-3 space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {selectedPaymentItems.slice(0, 6).map((item) => (
                  <p key={item.id} className="text-ink truncate tabular-nums">
                    <strong>
                      {formatDocumentTypeLabel(item.documentType)} {item.cedula}
                    </strong>
                    {item.holderName ? ` · ${item.holderName}` : ''} · Ref. {item.reference}
                  </p>
                ))}
                {selectedPaymentItems.length > 6 && (
                  <p className="text-ink-muted font-semibold pt-0.5">
                    + {selectedPaymentItems.length - 6} registro(s) adicional(es)
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-border-subtle flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={bulkDeletingPayments}
                  onClick={() => setBulkDeleteConfirmOpen(false)}
                  className="px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={bulkDeletingPayments}
                  onClick={() => void handleConfirmBulkDeletePayments()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>
                    {bulkDeletingPayments
                      ? 'Eliminando...'
                      : `Sí, eliminar (${selectedPaymentItems.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* PASSWORD-PROTECTED BOLD DELETE MODAL (+ MANDATORY FULL BACKUP)      */}
      {/* =================================================================== */}
      {boldDeleteTargets && boldDeleteTargets.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bold-delete-modal-title"
          onClick={closeBoldDeleteModal}
          className="fixed inset-0 z-[10000] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-red-600 shrink-0" />
                <h3
                  id="bold-delete-modal-title"
                  className="text-base font-extrabold text-brand-dark"
                >
                  Eliminar registro(s) de Pagos Bold
                </h3>
              </div>
              <button
                type="button"
                disabled={boldDeleting}
                onClick={closeBoldDeleteModal}
                aria-label="Cerrar ventana"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitBoldDelete} className="p-5 space-y-4" noValidate>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 leading-relaxed space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Respaldo automático obligatorio</span>
                </p>
                <p className="text-amber-900">
                  Al validar la contraseña, se descargará automáticamente un archivo con{' '}
                  <strong>todo el reporte completo de Pagos Bold ({boldPayments.length} registro(s))</strong>{' '}
                  y luego se eliminará(n) {boldDeleteTargets.length} registro(s).
                </p>
              </div>

              <div className="rounded-xl border border-border-subtle bg-surface-secondary p-3 space-y-1 max-h-32 overflow-y-auto text-xs">
                {boldDeleteTargets.slice(0, 5).map((row) => (
                  <p key={row.id} className="text-ink truncate tabular-nums">
                    <strong>Ref. {row.reference || `#${row.id}`}</strong>
                    {row.cedula ? ` · C.C. ${row.cedula}` : ''}
                    {row.amountDisplay ? ` · ${row.amountDisplay}` : ''}
                  </p>
                ))}
                {boldDeleteTargets.length > 5 && (
                  <p className="text-ink-muted font-semibold">
                    + {boldDeleteTargets.length - 5} registro(s) adicional(es)
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bold-delete-password-input"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Contraseña de confirmación *
                </label>
                <input
                  id="bold-delete-password-input"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  disabled={boldDeleting}
                  value={boldDeletePassword}
                  onChange={(e) => {
                    setBoldDeletePassword(e.target.value);
                    if (boldDeleteError) setBoldDeleteError('');
                  }}
                  placeholder="Ingresa la contraseña para confirmar"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              {boldDeleteError && (
                <p
                  role="alert"
                  className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{boldDeleteError}</span>
                </p>
              )}

              <div className="pt-2 border-t border-border-subtle flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={boldDeleting}
                  onClick={closeBoldDeleteModal}
                  className="px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={boldDeleting || !boldDeletePassword.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {boldDeleting ? 'Validando y eliminando...' : 'Descargar respaldo y eliminar'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
