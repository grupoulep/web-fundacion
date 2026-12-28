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
import type { BillingSettings, PaymentRecord } from '../security/firestoreTramites';
import {
  calculateInvoiceBreakdown,
  clampCopAmount,
  clampPercent,
  formatCopAmount,
  hasActiveBillingCharges,
} from '../utils/billingCalc';

export type PagosSubTab =
  | 'pagos'
  | 'pagos-bold'
  | 'registrar-personas'
  | 'impuestos-bold';
type RegisterMode = 'individual' | 'lista';
export type PaymentFilterKey = 'todos' | 'pagado' | 'pendiente' | 'mora' | 'sin-fecha';
type PaymentSortKey = 'recientes' | 'fecha-asc' | 'fecha-desc' | 'cedula-asc';
type BoldStatusFilterKey = 'todos' | 'APPROVED' | 'PENDING' | 'REJECTED';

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
  cedula: string;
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
  onSaveBillingSettings: (input: {
    taxLabel: string;
    taxPercent: number;
    taxFixedCop: number;
    boldPercent: number;
    boldFixedCop: number;
    boldPublicApiKey?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onClearNotice: () => void;
  onSavePayment: (
    input: SavePaymentInput,
    editingTarget?: PaymentRecord | null
  ) => Promise<{ ok: boolean; message: string }>;
  onUploadBulkFile: (file: File) => Promise<void>;
  onDownloadTemplate: () => void;
  onExportCsv: (rows: PaymentRecord[], label?: string) => void;
  onToggleStatus: (item: PaymentRecord) => Promise<void>;
  onDeletePayment: (item: PaymentRecord) => Promise<void>;
  onRefreshBoldPayments: () => void;
  onSyncBoldPayment: (item: BoldPaymentItem) => Promise<void>;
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
  onDownloadTemplate,
  onExportCsv,
  onToggleStatus,
  onDeletePayment,
  onRefreshBoldPayments,
  onSyncBoldPayment,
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

  // Bold payments sub-tab state
  const [boldFilter, setBoldFilter] = useState<BoldStatusFilterKey>('todos');
  const [boldSearch, setBoldSearch] = useState('');
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);

  // Person-by-person registration form state
  const [pCedula, setPCedula] = useState('');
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
  const [cfgBoldPercent, setCfgBoldPercent] = useState(String(billingSettings.boldPercent || 0));
  const [cfgBoldFixed, setCfgBoldFixed] = useState(String(billingSettings.boldFixedCop || 0));
  const [cfgBoldPublicApiKey, setCfgBoldPublicApiKey] = useState(
    billingSettings.boldPublicApiKey || ''
  );
  const [cfgSampleBase, setCfgSampleBase] = useState('100000');
  const [savingBillingCfg, setSavingBillingCfg] = useState(false);

  React.useEffect(() => {
    setCfgTaxLabel(billingSettings.taxLabel || 'Impuesto');
    setCfgTaxPercent(String(billingSettings.taxPercent || 0));
    setCfgTaxFixed(String(billingSettings.taxFixedCop || 0));
    setCfgBoldPercent(String(billingSettings.boldPercent || 0));
    setCfgBoldFixed(String(billingSettings.boldFixedCop || 0));
    setCfgBoldPublicApiKey(billingSettings.boldPublicApiKey || '');
  }, [
    billingSettings.taxLabel,
    billingSettings.taxPercent,
    billingSettings.taxFixedCop,
    billingSettings.boldPercent,
    billingSettings.boldFixedCop,
    billingSettings.boldPublicApiKey,
  ]);

  // Edit modal state (triggered from Pagos table)
  const [editingItem, setEditingItem] = useState<PaymentRecord | null>(null);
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

  const resetCreateForm = () => {
    setPCedula('');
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
      setFormLocalError('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
      return;
    }
    if (!cleanRef) {
      setFormLocalError('Ingresa el número de referencia del pago.');
      return;
    }
    if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
      setFormLocalError(
        'Selecciona una fecha límite válida o marca la opción "Sin fecha de caducidad".'
      );
      return;
    }

    setSavingNew(true);
    try {
      const res = await onSavePayment(
        {
          cedula: cleanCedula,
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
          cedula: editingItem.cedula,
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
                placeholder="Buscar por cédula, referencia, concepto o valor..."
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
                  ? 'Usa "Registrar personas" para agregar registros de forma individual o mediante lista CSV.'
                  : 'Prueba cambiando el estado o limpiando la búsqueda.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-surface-secondary border-b border-border-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Cédula</th>
                      <th className="py-3 px-4">Referencia</th>
                      <th className="py-3 px-4">Concepto</th>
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

                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-surface-secondary/60 transition-colors"
                        >
                          <td className="py-3.5 px-4 font-bold text-brand-dark tabular-nums whitespace-nowrap">
                            {item.cedula}
                          </td>

                          <td className="py-3.5 px-4 font-semibold text-ink tabular-nums whitespace-nowrap">
                            {item.reference}
                          </td>

                          <td className="py-3.5 px-4 text-ink-muted max-w-[220px]">
                            <span className="line-clamp-2">
                              {item.concept || '—'}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 tabular-nums whitespace-nowrap">
                            {(() => {
                              const bd = calculateInvoiceBreakdown(
                                item.amount,
                                effectivePaid,
                                billingSettings
                              );
                              if (!effectivePaid && bd.hasChargesApplied) {
                                return (
                                  <div className="space-y-0.5">
                                    <p className="font-bold text-brand">{bd.totalDisplay}</p>
                                    <p className="text-[11px] font-medium text-ink-muted">
                                      Base {bd.baseDisplay}
                                    </p>
                                  </div>
                                );
                              }
                              return (
                                <span className="font-bold text-brand">
                                  {item.amount || '—'}
                                </span>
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

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={boldSearch}
                  onChange={(e) => setBoldSearch(e.target.value)}
                  placeholder="Buscar cédula, referencia o ID Bold..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-surface-secondary border border-border-subtle text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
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
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-surface-secondary border-b border-border-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Fecha</th>
                      <th className="py-3 px-4">Cédula</th>
                      <th className="py-3 px-4">Factura / Concepto</th>
                      <th className="py-3 px-4">ID Bold / Método</th>
                      <th className="py-3 px-4">Valor</th>
                      <th className="py-3 px-4">Estado Webhook</th>
                      <th className="py-3 px-4 text-right">Factura</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs sm:text-sm">
                    {filteredBoldPayments.map((row) => {
                      const isApproved = row.status === 'APPROVED';
                      const isRejected = row.status === 'REJECTED' || row.status === 'VOIDED';
                      const isSyncing = syncingBoldId === row.id;
                      const formattedValue =
                        row.amountDisplay ||
                        (row.amountCop > 0
                          ? `$${row.amountCop.toLocaleString('es-CO')} ${row.currency}`
                          : '—');

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-surface-secondary/60 transition-colors"
                        >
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
                            {isApproved ? (
                              row.firestoreSynced ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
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
                                  {isSyncing ? 'Aplicando...' : 'Marcar factura pagada'}
                                </button>
                              )
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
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
          className="max-w-3xl mx-auto space-y-5"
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

          {/* Section 1: Titular y referencia */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                1
              </span>
              <h4 className="text-sm font-bold text-brand-dark">Titular y referencia</h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="pago-cedula"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Número de cédula *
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

              <div>
                <label
                  htmlFor="pago-referencia"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Referencia de pago *
                </label>
                <input
                  id="pago-referencia"
                  type="text"
                  maxLength={60}
                  value={pReference}
                  onChange={(e) => setPReference(e.target.value)}
                  placeholder="Ej. REF-2026-001"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Valor y concepto */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                2
              </span>
              <h4 className="text-sm font-bold text-brand-dark">Valor y concepto</h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="pago-valor"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Valor base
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
                  htmlFor="pago-concepto"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Concepto
                </label>
                <input
                  id="pago-concepto"
                  type="text"
                  maxLength={160}
                  value={pConcept}
                  onChange={(e) => setPConcept(e.target.value)}
                  placeholder="Ej. Cuota de formación / Matrícula"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary/60 border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </div>

            {!pIsPaid &&
              hasActiveBillingCharges(billingSettings) &&
              (() => {
                const preview = calculateInvoiceBreakdown(pAmount, false, billingSettings);
                if (!preview.hasChargesApplied) return null;
                return (
                  <div className="rounded-xl bg-surface-secondary/70 border border-border-subtle px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-muted">
                      Total con cargos activos ({billingSettings.taxLabel} + Bold):
                    </span>
                    <span className="font-extrabold text-brand tabular-nums">
                      {preview.totalDisplay}
                    </span>
                  </div>
                );
              })()}
          </section>

          {/* Section 3: Estado y vencimiento */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                3
              </span>
              <h4 className="text-sm font-bold text-brand-dark">Estado y vencimiento</h4>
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
                <div className="w-9 h-9 rounded-lg bg-brand/10 text-brand flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-brand-dark">1. Descargar plantilla</h4>
                  <p className="text-xs text-ink-muted">plantilla_pagos_ulep.csv</p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Usa esta plantilla oficial para llenar múltiples registros desde Excel o Google
                Sheets antes de subirlos.
              </p>

              <div className="rounded-xl bg-surface border border-border-subtle p-3.5 text-xs space-y-1.5 text-ink-muted">
                <p className="font-semibold text-brand-dark">Columnas del archivo:</p>
                <p>
                  <strong className="text-ink">cedula</strong>: solo dígitos (5 a 15 números)
                </p>
                <p>
                  <strong className="text-ink">referencia</strong>: código de referencia
                </p>
                <p>
                  <strong className="text-ink">valor</strong> y{' '}
                  <strong className="text-ink">concepto</strong>: opcionales
                </p>
                <p>
                  <strong className="text-ink">pagado</strong>: <code>SI</code> o <code>NO</code>
                </p>
                <p>
                  <strong className="text-ink">fecha_limite</strong>: <code>AAAA-MM-DD</code> o
                  vacío para sin caducidad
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

          {/* Card 2: Upload Bulk CSV List */}
          <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-brand/10 text-brand flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-brand-dark">2. Subir lista CSV</h4>
                  <p className="text-xs text-ink-muted">Hasta 500 registros por carga</p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Carga el archivo CSV diligenciado para crear nuevas facturas o actualizar las que
                coincidan en cédula y referencia en Firestore.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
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
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-brand bg-brand/5'
                    : 'border-border-subtle bg-surface hover:border-brand/60'
                }`}
              >
                <Upload className="w-6 h-6 text-brand mx-auto mb-2" />
                <p className="text-xs font-bold text-ink">
                  {importing
                    ? 'Subiendo registros a Firestore...'
                    : 'Arrastra tu archivo CSV aquí o haz clic'}
                </p>
                <p className="text-[11px] text-ink-muted mt-1">
                  Compatible con comas (,) y punto y coma (;)
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{importing ? 'Subiendo registros...' : 'Seleccionar archivo CSV'}</span>
            </button>
          </div>

          {/* Card 3: Export Payments CSV */}
          <div className="rounded-2xl border border-border-subtle bg-surface-secondary p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-brand/10 text-brand flex items-center justify-center shrink-0">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-brand-dark">3. Exportar registros</h4>
                  <p className="text-xs text-ink-muted tabular-nums">
                    {payments.length} registro(s) en total
                  </p>
                </div>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Descarga un reporte CSV con todos los pagos registrados o filtra únicamente el grupo
                que necesitas revisar.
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
                boldPercent: clampPercent(cfgBoldPercent),
                boldFixedCop: clampCopAmount(cfgBoldFixed),
                boldPublicApiKey: cfgBoldPublicApiKey.trim(),
              });
            } finally {
              setSavingBillingCfg(false);
            }
          }}
          className="max-w-4xl mx-auto space-y-5"
          noValidate
        >
          {/* Section 1: Impuestos al pago */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                  1
                </span>
                <div>
                  <h4 className="text-sm font-bold text-brand-dark">Impuestos al pago</h4>
                  <p className="text-xs text-ink-muted">
                    Se suma automáticamente sobre el valor base de cada factura pendiente.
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
          </section>

          {/* Section 2: Cobros de Bold por registro */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                2
              </span>
              <div>
                <h4 className="text-sm font-bold text-brand-dark">
                  Cobros de Bold por registro
                </h4>
                <p className="text-xs text-ink-muted">
                  Comisión porcentual y/o tarifa fija de pasarela aplicada por cada factura.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  Tarifa fija Bold por registro (COP)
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

            <div className="pt-4 border-t border-border-subtle space-y-1.5">
              <label
                htmlFor="cfg-bold-public-key"
                className="block text-xs font-semibold text-ink"
              >
                Llave de identidad pública de Bold (para pagos y donaciones en GitHub Pages sin servidor)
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
                Solo pega la <strong>Llave de identidad</strong> pública (~43 caracteres de Panel Bold → Integraciones). Nunca pegues tu Llave secreta (22 caracteres) aquí. Permite abrir el Botón de Pagos Bold directamente en <code>fundacionulep.fun</code> sin servidor externo.
              </p>
            </div>
          </section>

          {/* Section 3: Simulación en tiempo real y alcance */}
          {(() => {
            const draftSettings: BillingSettings = {
              taxLabel: cfgTaxLabel.trim() || 'Impuesto',
              taxPercent: clampPercent(cfgTaxPercent),
              taxFixedCop: clampCopAmount(cfgTaxFixed),
              boldPercent: clampPercent(cfgBoldPercent),
              boldFixedCop: clampCopAmount(cfgBoldFixed),
              applyToUnpaidOnly: true,
            };
            const sim = calculateInvoiceBreakdown(cfgSampleBase, false, draftSettings);
            return (
              <section className="rounded-2xl border border-border-subtle bg-surface-secondary/60 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border-subtle">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand/10 text-brand text-xs font-extrabold tabular-nums">
                      3
                    </span>
                    <h4 className="text-sm font-bold text-brand-dark">
                      Simulación y alcance del cambio
                    </h4>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="cfg-sample-base"
                      className="text-xs font-medium text-ink-muted whitespace-nowrap"
                    >
                      Probar con valor base:
                    </label>
                    <input
                      id="cfg-sample-base"
                      type="number"
                      min={0}
                      step="1000"
                      value={cfgSampleBase}
                      onChange={(e) => setCfgSampleBase(e.target.value)}
                      className="w-32 px-3 py-1.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-ink tabular-nums focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border-subtle bg-surface p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>Valor base</span>
                      <span className="font-semibold text-ink tabular-nums">{sim.baseDisplay}</span>
                    </div>
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>
                        {draftSettings.taxLabel}
                        {draftSettings.taxPercent > 0 ? ` (${draftSettings.taxPercent}%)` : ''}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">{sim.taxDisplay}</span>
                    </div>
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>
                        Cobro Bold
                        {draftSettings.boldPercent > 0 ? ` (${draftSettings.boldPercent}%)` : ''}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {sim.boldFeeDisplay}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-dashed border-border-subtle flex items-center justify-between text-sm">
                      <span className="font-bold text-brand-dark">Total en factura</span>
                      <span className="font-extrabold text-brand tabular-nums">
                        {sim.totalDisplay}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-subtle bg-surface p-4 flex flex-col justify-center space-y-2.5 text-xs">
                    <div className="flex items-start gap-2">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="text-ink">
                        <strong className="font-bold tabular-nums">{counts.pendiente}</strong>{' '}
                        factura(s) pendiente(s) se actualizarán automáticamente con estos cargos.
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <p className="text-ink-muted">
                        <strong className="font-bold text-ink tabular-nums">
                          {counts.pagado}
                        </strong>{' '}
                        factura(s) ya pagada(s) no sufrirán ningún cambio.
                      </p>
                    </div>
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
                setCfgBoldPercent('0');
                setCfgBoldFixed('0');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-ink text-sm font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Dejar en $0</span>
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
          className="fixed inset-0 z-[60] bg-brand-dark/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-secondary border-b border-border-subtle flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-brand tabular-nums">
                  Cédula {editingItem.cedula}
                </p>
                <h4 className="text-base font-extrabold text-brand-dark">
                  Editar datos de pago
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

            <form onSubmit={handleEditSubmit} className="p-5 space-y-4" noValidate>
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-pago-referencia"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Referencia de pago *
                  </label>
                  <input
                    id="edit-pago-referencia"
                    type="text"
                    maxLength={60}
                    value={editReference}
                    onChange={(e) => setEditReference(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-pago-valor"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Valor a pagar
                  </label>
                  <input
                    id="edit-pago-valor"
                    type="text"
                    maxLength={40}
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink tabular-nums focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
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
                  className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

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
                    Fecha límite de pago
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
                    <span>Sin fecha de caducidad</span>
                  </label>
                </div>
                <input
                  id="edit-pago-fecha"
                  type="date"
                  disabled={editNoDueDate}
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-surface border border-border-subtle text-sm text-ink disabled:bg-surface-secondary disabled:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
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
    </div>
  );
}
