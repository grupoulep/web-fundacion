import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  HeartHandshake,
  FileCheck2,
  ReceiptText,
  HelpCircle,
  Mail,
  Clock,
  Search,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Download,
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import PqrsInlinePanel from '../components/PqrsInlinePanel';
import ErrorBoundary from '../components/ErrorBoundary';
import AdminPortalOverlay from '../components/AdminPortalOverlay';
import BoldPayButton from '../components/BoldPayButton';
import BoldDonationWidget, {
  type DonationReturnStatus,
} from '../components/BoldDonationWidget';
import { resolveApiUrl } from '../lib/apiUrl';
import { FaqAccordionContent } from './PreguntasFrecuentesPage';
import { withBase } from '../security/paths';
import { getMediaData, getOrgData } from '../security/vault';
import { sanitizeExternalUrl } from '../security/security';
import {
  getBillingSettingsFromFirestore,
  getPublicPaymentsByCedulaFromFirestore,
  getPublicPazYSalvosByCedulaFromFirestore,
  togglePaymentPaidInFirestore,
  type BillingSettings,
  type PaymentRecord,
  type PazYSalvoRecord,
} from '../security/firestoreTramites';
import { auth, isFirebaseAdminUser } from '../security/firebase';
import { isSupabaseConfigured } from '../lib/supabase';
import { getPublicApprovedBoldPaymentsByCedulaFromSupabase } from '../security/supabaseTramites';
import {
  calculateInvoiceBreakdown,
  DEFAULT_BILLING_SETTINGS,
} from '../utils/billingCalc';
import { downloadInvoicePdf } from '../utils/invoicePdf';

type TramitesPanelId =
  | 'consulta-pagos'
  | 'paz-y-salvo'
  | 'donaciones'
  | 'pqrs'
  | 'preguntas-frecuentes';

const VALID_PANELS = new Set<TramitesPanelId>([
  'consulta-pagos',
  'paz-y-salvo',
  'donaciones',
  'pqrs',
  'preguntas-frecuentes',
]);

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function formatSpanishDate(dateStr: string): string {
  if (!DATE_REGEX.test(dateStr)) return dateStr;
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatReceiptDateTime(iso?: string): string {
  const parsed = iso ? new Date(iso) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const datePart = date.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart}`;
}

function getLocalTodayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface BoldWebhookRecord {
  invoiceId: string;
  reference: string;
  paymentLinkId: string;
  paymentMethod: string;
  amountDisplay: string;
  transactionDate: string;
}

interface BoldReturnNoticeState {
  tone: 'ok' | 'info' | 'err';
  text: string;
}

const BOLD_PENDING_WINDOW_MS = 24 * 60 * 60 * 1000;

function parseTimestampMs(raw?: string): number {
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) return direct;
  const normalized = trimmed
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00');
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isWithin24Hours(rawDate?: string, nowMs = Date.now()): boolean {
  const ts = parseTimestampMs(rawDate);
  if (ts <= 0) return false;
  return nowMs - ts < BOLD_PENDING_WINDOW_MS;
}

function PublicConsultaPagosPanel({
  emailAdmin,
  phoneMain,
  nit,
  addressShort,
  logoUrl,
}: {
  emailAdmin: string;
  phoneMain: string;
  nit: string;
  addressShort: string;
  logoUrl: string;
}) {
  const [cedulaInput, setCedulaInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchedCedula, setSearchedCedula] = useState<string | null>(null);
  const [results, setResults] = useState<PaymentRecord[]>([]);
  const [boldApprovedList, setBoldApprovedList] = useState<BoldWebhookRecord[]>([]);
  const [boldInProcessList, setBoldInProcessList] = useState<BoldWebhookRecord[]>([]);
  const [boldCancelledList, setBoldCancelledList] = useState<BoldWebhookRecord[]>([]);
  const [activeWaitingIds, setActiveWaitingIds] = useState<Record<string, number>>({});
  const [dismissedPendingByInvoice, setDismissedPendingByInvoice] = useState<
    Record<string, number>
  >({});
  const [billingSettings, setBillingSettings] = useState<BillingSettings>({
    ...DEFAULT_BILLING_SETTINGS,
  });
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [payErrorByInvoice, setPayErrorByInvoice] = useState<Record<string, string>>({});
  const [boldReturnNotice, setBoldReturnNotice] = useState<BoldReturnNoticeState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const syncedFirestoreInvoiceIdsRef = useRef<Set<string>>(new Set());

  const todayStamp = getLocalTodayStamp();

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const normalizeRefSlug = (raw: string) => raw.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

  const syncApprovedInvoiceToFirestoreIfAdmin = (invoice: PaymentRecord) => {
    if (invoice.isPaid) return;
    if (!isFirebaseAdminUser(auth.currentUser)) return;
    if (syncedFirestoreInvoiceIdsRef.current.has(invoice.id)) return;
    syncedFirestoreInvoiceIdsRef.current.add(invoice.id);
    void togglePaymentPaidInFirestore(invoice, true).catch(() => {
      syncedFirestoreInvoiceIdsRef.current.delete(invoice.id);
    });
  };

  const matchesBoldEntry = (invoice: PaymentRecord, entry: BoldWebhookRecord): boolean => {
    if (entry.invoiceId && entry.invoiceId === invoice.id) return true;
    const refLower = invoice.reference.trim().toLowerCase();
    const entryRefLower = entry.reference.trim().toLowerCase();
    if (entryRefLower && entryRefLower === refLower) return true;
    const refSlug = normalizeRefSlug(invoice.reference);
    const entryRefSlug = normalizeRefSlug(entry.reference);
    if (refSlug && entryRefSlug && (entryRefSlug === refSlug || refSlug.startsWith(entryRefSlug))) {
      return true;
    }
    if (refSlug && entry.paymentLinkId) {
      const linkLower = entry.paymentLinkId.toLowerCase();
      if (linkLower.includes(`-${refSlug}-`)) return true;
    }
    return false;
  };

  const findLatestMatching = (
    invoice: PaymentRecord,
    list: BoldWebhookRecord[],
    require24h: boolean
  ): BoldWebhookRecord | undefined => {
    let best: BoldWebhookRecord | undefined;
    let bestTs = -1;
    for (const entry of list) {
      if (require24h && !isWithin24Hours(entry.transactionDate, nowMs)) continue;
      if (!matchesBoldEntry(invoice, entry)) continue;
      const ts = parseTimestampMs(entry.transactionDate);
      if (!best || ts >= bestTs) {
        best = entry;
        bestTs = ts;
      }
    }
    return best;
  };

  const getInvoiceWebhookState = (invoice: PaymentRecord) => {
    const approvedMatch = findLatestMatching(invoice, boldApprovedList, false);
    const effectiveIsPaid = invoice.isPaid || Boolean(approvedMatch);
    if (effectiveIsPaid) {
      return {
        effectiveIsPaid: true,
        isWaitingWebhook: false,
        isDeniedByWebhook: false,
        approvedMatch,
        deniedMatch: undefined as BoldWebhookRecord | undefined,
      };
    }

    const pendingMatch = findLatestMatching(invoice, boldInProcessList, true);
    const deniedMatch = findLatestMatching(invoice, boldCancelledList, true);
    const pendingTs = pendingMatch ? parseTimestampMs(pendingMatch.transactionDate) : 0;
    const deniedTs = deniedMatch ? parseTimestampMs(deniedMatch.transactionDate) : 0;
    const localStartedTs = activeWaitingIds[invoice.id] || 0;
    const dismissedAt = dismissedPendingByInvoice[invoice.id] || 0;

    const latestPendingTs = Math.max(pendingTs, localStartedTs);
    const hasActivePending = latestPendingTs > dismissedAt && latestPendingTs >= deniedTs;
    const isDeniedByWebhook = Boolean(deniedMatch) && deniedTs > latestPendingTs;

    return {
      effectiveIsPaid: false,
      isWaitingWebhook: hasActivePending,
      isDeniedByWebhook,
      approvedMatch: undefined as BoldWebhookRecord | undefined,
      deniedMatch: isDeniedByWebhook ? deniedMatch : undefined,
    };
  };

  const fetchPublicBoldWebhookStatus = async (
    cleanCedula: string
  ): Promise<{
    approved: BoldWebhookRecord[];
    inProcess: BoldWebhookRecord[];
    cancelled: BoldWebhookRecord[];
  }> => {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/public/bold-status/${encodeURIComponent(cleanCedula)}`),
        { cache: 'no-store' }
      );
      if (!res.ok) return { approved: [], inProcess: [], cancelled: [] };
      const ct = res.headers.get('content-type') || '';
      if (!ct.toLowerCase().includes('application/json')) {
        return { approved: [], inProcess: [], cancelled: [] };
      }
      const json = (await res.json()) as {
        approved?: BoldWebhookRecord[];
        inProcess?: BoldWebhookRecord[];
        cancelled?: BoldWebhookRecord[];
      };
      return {
        approved: Array.isArray(json.approved) ? json.approved : [],
        inProcess: Array.isArray(json.inProcess) ? json.inProcess : [],
        cancelled: Array.isArray(json.cancelled) ? json.cancelled : [],
      };
    } catch {
      return { approved: [], inProcess: [], cancelled: [] };
    }
  };

  const dedupeBoldRecords = (list: BoldWebhookRecord[]): BoldWebhookRecord[] => {
    const out: BoldWebhookRecord[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const key = `${item.invoiceId}|${item.reference.toLowerCase()}|${item.paymentLinkId}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
    return out;
  };

  const handleBoldCheckoutStarted = (invoice: PaymentRecord) => {
    const startedAt = Date.now();
    setActiveWaitingIds((prev) => ({ ...prev, [invoice.id]: startedAt }));
    setDismissedPendingByInvoice((prev) => {
      if (!(invoice.id in prev)) return prev;
      const next = { ...prev };
      delete next[invoice.id];
      return next;
    });
    setBoldReturnNotice({
      tone: 'info',
      text: `Pasarela Bold abierta para la factura Ref. ${invoice.reference}. Al completar el pago, Bold enviará la señal webhook para aceptarlo o negarlo automáticamente.`,
    });
  };

  const runLookup = async (cleanCedula: string, autoExpandRef?: string) => {
    setErrorMsg('');
    setLoading(true);
    setSearchedCedula(cleanCedula);
    setResults([]);
    setBoldApprovedList([]);
    setBoldInProcessList([]);
    setBoldCancelledList([]);
    setSelectedInvoiceId(null);
    setPayErrorByInvoice({});

    try {
      const [payments, boldStatusApi, boldStatusSupabase, liveBillingSettings] = await Promise.all([
        getPublicPaymentsByCedulaFromFirestore(cleanCedula),
        fetchPublicBoldWebhookStatus(cleanCedula),
        isSupabaseConfigured
          ? getPublicApprovedBoldPaymentsByCedulaFromSupabase(cleanCedula).catch(
              () => [] as BoldWebhookRecord[]
            )
          : Promise.resolve([] as BoldWebhookRecord[]),
        getBillingSettingsFromFirestore().catch(() => ({ ...DEFAULT_BILLING_SETTINGS })),
      ]);

      const mergedApproved = dedupeBoldRecords([...boldStatusApi.approved, ...boldStatusSupabase]);
      const mergedInProcess = dedupeBoldRecords(boldStatusApi.inProcess);
      const mergedCancelled = dedupeBoldRecords(boldStatusApi.cancelled);

      const syncedPayments = payments.map((inv) => {
        const matchedApproved = mergedApproved.some((e) => matchesBoldEntry(inv, e));
        if (matchedApproved && !inv.isPaid) {
          syncApprovedInvoiceToFirestoreIfAdmin(inv);
          return { ...inv, isPaid: true };
        }
        return inv;
      });

      setResults(syncedPayments);
      setBoldApprovedList(mergedApproved);
      setBoldInProcessList(mergedInProcess);
      setBoldCancelledList(mergedCancelled);
      setBillingSettings(liveBillingSettings);

      if (autoExpandRef) {
        const targetLower = autoExpandRef.trim().toLowerCase();
        const targetSlug = normalizeRefSlug(autoExpandRef);
        const match = syncedPayments.find(
          (item) =>
            item.reference.trim().toLowerCase() === targetLower ||
            (targetSlug && normalizeRefSlug(item.reference) === targetSlug)
        );
        if (match) {
          setSelectedInvoiceId(match.id);
        }
      } else if (syncedPayments.length === 1) {
        setSelectedInvoiceId(syncedPayments[0].id);
      }
    } catch {
      setErrorMsg('No se pudieron consultar tus facturas en este momento. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  // Poll pure Bold webhook status whenever any displayed invoice is awaiting Bold's webhook signal
  const waitingInvoices = results.filter((inv) => getInvoiceWebhookState(inv).isWaitingWebhook);
  const hasAnyWaitingInvoice = waitingInvoices.length > 0;

  useEffect(() => {
    if (!searchedCedula || loading || !hasAnyWaitingInvoice) return;
    let active = true;
    let ticks = 0;
    let inFlight = false;
    const MAX_TICKS = 120; // ~5 minutes waiting for Bold webhook signal
    const followUpTimeouts: number[] = [];

    const pollWebhookStatus = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const [apiStatus, sbApproved] = await Promise.all([
          fetchPublicBoldWebhookStatus(searchedCedula),
          isSupabaseConfigured
            ? getPublicApprovedBoldPaymentsByCedulaFromSupabase(searchedCedula).catch(
                () => [] as BoldWebhookRecord[]
              )
            : Promise.resolve([] as BoldWebhookRecord[]),
        ]);
        if (!active) return;

        const nextApproved = dedupeBoldRecords([...apiStatus.approved, ...sbApproved]);
        const nextInProcess = dedupeBoldRecords(apiStatus.inProcess);
        const nextCancelled = dedupeBoldRecords(apiStatus.cancelled);

        setBoldApprovedList(nextApproved);
        setBoldInProcessList(nextInProcess);
        setBoldCancelledList(nextCancelled);

        const newlyPaidIds = new Set<string>();
        const newlyDeniedIds = new Set<string>();

        for (const inv of waitingInvoices) {
          const isApprovedNow = nextApproved.some((e) => matchesBoldEntry(inv, e));
          if (isApprovedNow) {
            newlyPaidIds.add(inv.id);
            syncApprovedInvoiceToFirestoreIfAdmin(inv);
            setBoldReturnNotice({
              tone: 'ok',
              text: `¡Pago aceptado por Bold! La factura Ref. ${inv.reference} cambió automáticamente a Ya pagada.`,
            });
            continue;
          }

          const latestPending = findLatestMatching(inv, nextInProcess, true);
          const latestDenied = findLatestMatching(inv, nextCancelled, true);
          const pendingTs = latestPending ? parseTimestampMs(latestPending.transactionDate) : 0;
          const deniedTs = latestDenied ? parseTimestampMs(latestDenied.transactionDate) : 0;

          if (latestDenied && deniedTs > pendingTs) {
            newlyDeniedIds.add(inv.id);
            setBoldReturnNotice({
              tone: 'err',
              text: `Pago negado por Bold para la factura Ref. ${inv.reference}. La factura sigue pendiente y puedes intentarlo nuevamente.`,
            });
          }
        }

        if (newlyPaidIds.size > 0 || newlyDeniedIds.size > 0) {
          setActiveWaitingIds((prev) => {
            const next = { ...prev };
            newlyPaidIds.forEach((id) => delete next[id]);
            newlyDeniedIds.forEach((id) => delete next[id]);
            return next;
          });
        }

        if (newlyPaidIds.size > 0) {
          setResults((prev) =>
            prev.map((inv) => (newlyPaidIds.has(inv.id) ? { ...inv, isPaid: true } : inv))
          );
        }
      } finally {
        inFlight = false;
      }
    };

    const triggerImmediateChecks = () => {
      void pollWebhookStatus();
      followUpTimeouts.push(
        window.setTimeout(() => void pollWebhookStatus(), 1500),
        window.setTimeout(() => void pollWebhookStatus(), 3500)
      );
    };

    const timer = window.setInterval(() => {
      if (!active) return;
      ticks += 1;
      if (ticks > MAX_TICKS) {
        window.clearInterval(timer);
        return;
      }
      void pollWebhookStatus();
    }, 2500);

    // Refresh immediately when Bold closes its embedded checkout modal
    const handleBoldMessage = (event: MessageEvent) => {
      try {
        const originHost = new URL(event.origin).hostname.toLowerCase();
        const isBoldOrigin = originHost === 'bold.co' || originHost.endsWith('.bold.co');
        if (!isBoldOrigin && event.origin !== window.location.origin) return;
      } catch {
        return;
      }
      const data = event.data as { type?: string } | null;
      if (data && typeof data === 'object' && data.type === 'BOLD_CHECKOUT_EVENT') {
        triggerImmediateChecks();
      }
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of Array.from(m.removedNodes)) {
          if (
            node instanceof HTMLElement &&
            node.tagName.toLowerCase() === 'bold-embedded-checkout'
          ) {
            triggerImmediateChecks();
            return;
          }
        }
      }
    });
    if (document.body) {
      observer.observe(document.body, { childList: true });
    }

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      triggerImmediateChecks();
    };

    window.addEventListener('message', handleBoldMessage);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      active = false;
      window.clearInterval(timer);
      followUpTimeouts.forEach((id) => window.clearTimeout(id));
      observer.disconnect();
      window.removeEventListener('message', handleBoldMessage);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [searchedCedula, loading, hasAnyWaitingInvoice, results, boldInProcessList, activeWaitingIds]);

  // Handle return redirect from Bold (?bold-order-id=ULEP-<cedula>-<refSlug>-<suffix>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const boldOrderId = (params.get('bold-order-id') || '').trim();
    if (
      params.get('bold_donation') === '1' ||
      boldOrderId.toUpperCase().startsWith('DON-ULEP-')
    ) {
      return;
    }
    const hasBoldReturn =
      params.get('bold_return') === '1' ||
      Boolean(params.get('bold-tx-status')) ||
      Boolean(boldOrderId);
    if (!hasBoldReturn) return;

    const parsedOrder = /^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$/i.exec(boldOrderId);
    const resolvedCedula = (params.get('cedula') || parsedOrder?.[1] || '').replace(/\D/g, '');
    const resolvedRef = (params.get('ref') || parsedOrder?.[2] || '').trim();

    window.history.replaceState(null, '', `${window.location.pathname}#consulta-pagos`);

    if (CEDULA_REGEX.test(resolvedCedula)) {
      setCedulaInput(resolvedCedula);
      setBoldReturnNotice({
        tone: 'info',
        text: 'Regresaste de Bold. Verificando la señal webhook de confirmación para tu factura...',
      });
      void runLookup(resolvedCedula, resolvedRef);
    }
  }, []);

  const handleDownloadInvoice = async (invoice: PaymentRecord, effectiveIsPaid: boolean) => {
    if (downloadingInvoiceId) return;
    setDownloadingInvoiceId(invoice.id);
    try {
      await downloadInvoicePdf({
        payment: { ...invoice, isPaid: effectiveIsPaid },
        dueDateFormatted:
          invoice.hasDueDate && invoice.dueDate
            ? formatSpanishDate(invoice.dueDate)
            : 'Sin fecha límite',
        nit,
        addressShort,
        emailAdmin,
        phoneMain,
        logoUrl,
      });
    } catch {
      setErrorMsg('No se pudo generar la factura en PDF. Intenta de nuevo.');
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleLookup = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setBoldReturnNotice(null);
    const cleanCedula = cedulaInput.replace(/\D/g, '');
    if (!CEDULA_REGEX.test(cleanCedula)) {
      setErrorMsg('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
      return;
    }

    await runLookup(cleanCedula);
  };

  const buildBarcodeBars = (seed: string): string[] => {
    const clean = seed.trim() || 'ULEP-0000';
    const widths = ['w-[1.5px]', 'w-[2.5px]', 'w-[4px]', 'w-[2px]'];
    const bars: string[] = [];
    for (let i = 0; i < 36; i += 1) {
      const code = clean.charCodeAt(i % clean.length);
      const val = (code * (i + 7) + i * 13) % widths.length;
      bars.push(widths[val]);
    }
    return bars;
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-5 sm:space-y-7">
      <div className="space-y-1.5 text-center">
        <h2 className="text-[1.25rem] sm:text-2xl font-extrabold text-ink tracking-tight">
          Consulta y Pago de Facturas
        </h2>
        <p className="text-[14px] sm:text-[15px] text-ink-muted leading-relaxed">
          Ingresa tu cédula para verificar tus facturas y pagar el valor exacto a través de Bold.
        </p>
      </div>

      {/* Cedula Lookup Form */}
      <form
        onSubmit={handleLookup}
        className="rounded-[30px] border border-border-subtle bg-surface shadow-sm p-4 sm:p-6 space-y-3"
        noValidate
      >
        <label
          htmlFor="consulta-cedula"
          className="block text-sm font-semibold text-ink px-2"
        >
          Número de cédula
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="consulta-cedula"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            placeholder="Ingresa tu cédula sin puntos"
            value={cedulaInput}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey) return;
              const allowedKeys = [
                'Backspace',
                'Delete',
                'Tab',
                'Enter',
                'Escape',
                'ArrowLeft',
                'ArrowRight',
                'Home',
                'End',
              ];
              if (!allowedKeys.includes(e.key) && !/^[0-9]$/.test(e.key)) {
                e.preventDefault();
              }
            }}
            onChange={(e) => setCedulaInput(e.target.value.replace(/\D/g, '').slice(0, 15))}
            className="flex-1 min-h-[52px] px-5 py-3 rounded-full bg-surface-secondary/75 border border-border-subtle text-base text-ink placeholder:text-ink-muted tabular-nums transition-all duration-200 focus:bg-surface focus:outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[52px] px-7 py-3 rounded-full bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm sm:text-base font-semibold shadow-xs transition-all duration-200 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-4 h-4 text-on-brand" />
            <span>{loading ? 'Verificando...' : 'Verificar facturas'}</span>
          </button>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="text-xs font-medium text-red-700 flex items-center gap-1.5 px-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}
      </form>

      {boldReturnNotice && (
        <div
          role="status"
          className={`rounded-[24px] border px-5 py-3.5 text-xs sm:text-sm flex items-start gap-2.5 shadow-xs ${
            boldReturnNotice.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : boldReturnNotice.tone === 'info'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {boldReturnNotice.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : boldReturnNotice.tone === 'info' ? (
            <Clock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          )}
          <span>{boldReturnNotice.text}</span>
        </div>
      )}

      {searchedCedula && !loading && !errorMsg && (
        <div>
          {results.length > 0 ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm font-medium text-ink-muted text-center tabular-nums">
                {results.length}{' '}
                {results.length === 1 ? 'factura encontrada' : 'facturas encontradas'} · Toca una
                factura para ver el detalle y pagar
              </p>

              <div className="space-y-3.5">
                {results.map((item) => {
                  const isSelected = selectedInvoiceId === item.id;
                  const {
                    effectiveIsPaid,
                    isWaitingWebhook,
                    isDeniedByWebhook,
                    approvedMatch,
                  } = getInvoiceWebhookState(item);
                  const overdue =
                    !effectiveIsPaid &&
                    !isWaitingWebhook &&
                    item.hasDueDate &&
                    DATE_REGEX.test(item.dueDate) &&
                    item.dueDate < todayStamp;
                  const isDownloading = downloadingInvoiceId === item.id;
                  const payError = payErrorByInvoice[item.id];
                  const breakdown = calculateInvoiceBreakdown(
                    item.amount,
                    effectiveIsPaid,
                    billingSettings,
                    effectiveIsPaid ? approvedMatch?.amountDisplay : undefined
                  );
                  const effectiveInvoice: PaymentRecord = {
                    ...item,
                    amount: breakdown.totalDisplay !== '—' ? breakdown.totalDisplay : item.amount,
                  };
                  const barcodeBars = buildBarcodeBars(item.reference || item.id);

                  return (
                    <div
                      key={item.id}
                      className={`rounded-[28px] border transition-all duration-200 overflow-hidden ${
                        isSelected
                          ? 'border-brand/60 bg-surface-secondary shadow-md ring-1 ring-brand/15'
                          : 'border-border-subtle bg-surface shadow-xs hover:border-brand/45 hover:shadow-md hover:-translate-y-0.5'
                      }`}
                    >
                      {/* Invoice Summary Row */}
                      <button
                        type="button"
                        aria-expanded={isSelected}
                        onClick={() =>
                          setSelectedInvoiceId((prev) => (prev === item.id ? null : item.id))
                        }
                        className={`w-full text-left px-4 sm:px-6 py-3.5 sm:py-5 transition-colors cursor-pointer flex items-center justify-between gap-3 sm:gap-4 ${
                          isSelected
                            ? 'bg-surface border-b border-border-subtle'
                            : 'bg-surface hover:bg-surface-secondary/40'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              effectiveIsPaid
                                ? 'bg-emerald-50 text-emerald-700'
                                : isWaitingWebhook
                                  ? 'bg-sky-50 text-sky-700'
                                  : isDeniedByWebhook || overdue
                                    ? 'bg-red-50 text-red-700'
                                    : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {effectiveIsPaid ? (
                              <CheckCircle2 className="w-5 h-5" />
                            ) : isWaitingWebhook ? (
                              <Clock className="w-5 h-5" />
                            ) : isDeniedByWebhook || overdue ? (
                              <AlertCircle className="w-5 h-5" />
                            ) : (
                              <ReceiptText className="w-5 h-5" />
                            )}
                          </span>

                          <div className="min-w-0">
                            <p className="text-sm sm:text-base font-bold text-ink truncate">
                              {item.concept || `Factura N.º ${item.reference}`}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-xs">
                              <span
                                className={`font-semibold ${
                                  effectiveIsPaid
                                    ? 'text-emerald-700'
                                    : isWaitingWebhook
                                      ? 'text-sky-700'
                                      : isDeniedByWebhook || overdue
                                        ? 'text-red-700'
                                        : 'text-amber-700'
                                }`}
                              >
                                {effectiveIsPaid
                                  ? 'Ya pagada'
                                  : isWaitingWebhook
                                    ? 'Esperando señal de Bold'
                                    : isDeniedByWebhook
                                      ? 'Pago negado por Bold'
                                      : overdue
                                        ? 'En mora'
                                        : 'Pendiente'}
                              </span>
                              <span aria-hidden="true" className="text-ink-muted">
                                ·
                              </span>
                              <span className="text-ink-muted tabular-nums">
                                Ref. {item.reference}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                          {breakdown.totalDisplay && breakdown.totalDisplay !== '—' && (
                            <span className="text-sm sm:text-base font-extrabold text-ink tabular-nums">
                              {breakdown.totalDisplay}
                            </span>
                          )}

                          <span
                            aria-hidden="true"
                            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                              isSelected
                                ? 'bg-brand text-on-brand'
                                : 'bg-surface-secondary text-ink-muted'
                            }`}
                          >
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-200 ${
                                isSelected ? 'rotate-180' : ''
                              }`}
                            />
                          </span>
                        </div>
                      </button>

                      {/* Expanded Invoice Ticket */}
                      {isSelected && (
                        <div className="bg-surface-secondary px-3 sm:px-6 py-5 sm:py-8">
                          <div className="relative max-w-md mx-auto rounded-[24px] sm:rounded-[28px] border border-border-subtle bg-surface shadow-lg overflow-hidden">
                            <div
                              aria-hidden="true"
                              className="pointer-events-none select-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden"
                            >
                              <div
                                className={`-rotate-[22deg] border-4 rounded-2xl px-6 py-1.5 ${
                                  effectiveIsPaid
                                    ? 'border-emerald-600/20'
                                    : isWaitingWebhook
                                      ? 'border-sky-600/20'
                                      : 'border-red-600/20'
                                }`}
                              >
                                <span
                                  className={`block text-3xl sm:text-4xl font-black uppercase tracking-[0.22em] whitespace-nowrap ${
                                    effectiveIsPaid
                                      ? 'text-emerald-600/[0.14]'
                                      : isWaitingWebhook
                                        ? 'text-sky-600/[0.14]'
                                        : 'text-red-600/[0.14]'
                                  }`}
                                >
                                  {effectiveIsPaid
                                    ? 'YA PAGADA'
                                    : isWaitingWebhook
                                      ? 'EN ESPERA'
                                      : 'NO PAGO'}
                                </span>
                              </div>
                            </div>

                            <div aria-hidden="true" className="h-1.5 w-full bg-brand-gradient" />

                            {/* Ticket Header */}
                            <div className="px-6 pt-6 pb-5 text-center space-y-1">
                              <img
                                src={logoUrl}
                                alt="La Fundación ULEP"
                                className="h-11 w-auto mx-auto object-contain mb-2"
                              />
                              <p className="text-base font-extrabold text-ink tracking-tight">
                                La Fundación ULEP
                              </p>
                              <p className="text-xs font-medium text-ink-muted tabular-nums">
                                NIT {nit}
                              </p>
                              <p className="text-xs text-ink-muted">{addressShort}</p>
                              <p className="text-[11px] text-ink-muted break-words">
                                Tel. {phoneMain} · {emailAdmin}
                              </p>
                            </div>

                            <div
                              aria-hidden="true"
                              className="relative flex items-center my-0.5"
                            >
                              <span className="w-6 h-6 rounded-full bg-surface-secondary border border-border-subtle -ml-[13px] shrink-0" />
                              <div className="flex-1 border-t-2 border-dashed border-border-subtle mx-2" />
                              <span className="w-6 h-6 rounded-full bg-surface-secondary border border-border-subtle -mr-[13px] shrink-0" />
                            </div>

                            {/* Ticket Identity & Status */}
                            <div className="px-6 py-4 text-center space-y-1.5">
                              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-muted">
                                Factura de pago
                              </p>
                              <p className="text-base font-extrabold text-ink font-mono tabular-nums">
                                N.º {item.reference}
                              </p>
                              <div className="inline-flex items-center justify-center gap-1.5 pt-0.5 text-xs font-bold">
                                {effectiveIsPaid ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                ) : isWaitingWebhook ? (
                                  <Clock className="w-4 h-4 text-sky-700 shrink-0" />
                                ) : isDeniedByWebhook || overdue ? (
                                  <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                                ) : (
                                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                                )}
                                <span
                                  className={
                                    effectiveIsPaid
                                      ? 'text-emerald-700'
                                      : isWaitingWebhook
                                        ? 'text-sky-700'
                                        : isDeniedByWebhook || overdue
                                          ? 'text-red-700'
                                          : 'text-amber-700'
                                  }
                                >
                                  {effectiveIsPaid
                                    ? approvedMatch
                                      ? 'Ya pagada · Aceptada por Bold'
                                      : 'Ya pagada'
                                    : isWaitingWebhook
                                      ? 'Esperando señal webhook de Bold'
                                      : isDeniedByWebhook
                                        ? 'Pago negado por Bold'
                                        : overdue
                                          ? 'En mora'
                                          : 'Pendiente de pago'}
                                </span>
                              </div>
                            </div>

                            {/* Ticket Details */}
                            <div className="px-4 sm:px-6 py-4 space-y-2.5 text-[13.5px] sm:text-sm border-t border-border-subtle/70">
                              <div className="flex items-baseline justify-between gap-4">
                                <span className="text-xs text-ink-muted shrink-0">Fecha y hora</span>
                                <span className="font-medium text-ink tabular-nums text-right">
                                  {formatReceiptDateTime(
                                    effectiveIsPaid
                                      ? approvedMatch?.transactionDate ||
                                          item.updatedAt ||
                                          item.createdAt
                                      : item.createdAt || item.updatedAt
                                  )}
                                </span>
                              </div>

                              <div className="flex items-baseline justify-between gap-4">
                                <span className="text-xs text-ink-muted shrink-0">Titular</span>
                                <span className="font-semibold text-ink tabular-nums text-right">
                                  C.C. {item.cedula}
                                </span>
                              </div>

                              <div className="flex items-baseline justify-between gap-4">
                                <span className="text-xs text-ink-muted shrink-0">Concepto</span>
                                <span className="font-semibold text-ink text-right">
                                  {item.concept || 'Pago institucional'}
                                </span>
                              </div>

                              <div className="flex items-baseline justify-between gap-4">
                                <span className="text-xs text-ink-muted shrink-0">Fecha límite</span>
                                <span className="font-medium text-ink text-right">
                                  {item.hasDueDate && item.dueDate
                                    ? formatSpanishDate(item.dueDate)
                                    : 'Sin fecha límite'}
                                </span>
                              </div>

                              {effectiveIsPaid && approvedMatch && (
                                <div className="flex items-baseline justify-between gap-4 pt-1">
                                  <span className="text-xs text-ink-muted shrink-0">
                                    Señal Bold
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 text-right">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Aceptado
                                      {approvedMatch.paymentMethod
                                        ? ` · ${approvedMatch.paymentMethod}`
                                        : ''}
                                    </span>
                                  </span>
                                </div>
                              )}
                            </div>

                            <div
                              aria-hidden="true"
                              className="relative flex items-center my-0.5"
                            >
                              <span className="w-6 h-6 rounded-full bg-surface-secondary border border-border-subtle -ml-[13px] shrink-0" />
                              <div className="flex-1 border-t-2 border-dashed border-border-subtle mx-2" />
                              <span className="w-6 h-6 rounded-full bg-surface-secondary border border-border-subtle -mr-[13px] shrink-0" />
                            </div>

                            {/* Total Amount */}
                            <div className="px-4 sm:px-6 py-4 space-y-2.5">
                              {!effectiveIsPaid && breakdown.hasChargesApplied && (
                                <div className="space-y-1.5 pb-2.5 border-b border-dashed border-border-subtle text-xs">
                                  <div className="flex items-baseline justify-between gap-4 text-ink-muted">
                                    <span>Subtotal</span>
                                    <span className="font-medium text-ink tabular-nums">
                                      {breakdown.baseDisplay}
                                    </span>
                                  </div>
                                  {breakdown.taxCop > 0 && (
                                    <div className="flex items-baseline justify-between gap-4 text-ink-muted">
                                      <span>
                                        {billingSettings.taxLabel || 'Impuesto'}
                                        {billingSettings.taxPercent > 0
                                          ? ` (${billingSettings.taxPercent}%)`
                                          : ''}
                                      </span>
                                      <span className="font-medium text-ink tabular-nums">
                                        {breakdown.taxDisplay}
                                      </span>
                                    </div>
                                  )}
                                  {breakdown.boldFeeCop > 0 && (
                                    <div className="flex items-baseline justify-between gap-4 text-ink-muted">
                                      <span>
                                        Cobro Bold
                                        {billingSettings.boldPercent > 0
                                          ? ` (${billingSettings.boldPercent}%)`
                                          : ''}
                                      </span>
                                      <span className="font-medium text-ink tabular-nums">
                                        {breakdown.boldFeeDisplay}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="flex items-baseline justify-between gap-4">
                                <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                                  {effectiveIsPaid ? 'Total pagado' : 'Valor a pagar en Bold'}
                                </span>
                                <span className="text-2xl font-extrabold text-brand tabular-nums">
                                  {breakdown.totalDisplay}
                                </span>
                              </div>

                              <div className="pt-2 flex flex-col items-center gap-1.5">
                                <div
                                  aria-hidden="true"
                                  className="flex items-stretch justify-center gap-[2px] h-9 w-full max-w-[240px] opacity-75 overflow-hidden"
                                >
                                  {barcodeBars.map((widthClass, idx) => (
                                    <span
                                      key={idx}
                                      className={`bg-ink rounded-[1px] shrink-0 ${widthClass}`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[10px] font-mono tracking-[0.22em] text-ink-muted tabular-nums">
                                  {item.reference}
                                </span>
                              </div>
                            </div>

                            {/* Actions & Webhook Status */}
                            <div className="relative z-20 px-4 sm:px-6 py-4 bg-surface-secondary/50 border-t border-dashed border-border-subtle space-y-3">
                              {effectiveIsPaid && (
                                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-center space-y-0.5 text-xs text-emerald-900">
                                  <p className="font-bold text-emerald-800 inline-flex items-center justify-center gap-1.5">
                                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                                    <span>Factura ya pagada</span>
                                  </p>
                                  {approvedMatch && (
                                    <p className="text-emerald-800/90">
                                      Confirmada por señal webhook de Bold
                                      {approvedMatch.paymentMethod
                                        ? ` (${approvedMatch.paymentMethod})`
                                        : ''}
                                      .
                                    </p>
                                  )}
                                </div>
                              )}

                              {isWaitingWebhook && (
                                <div className="rounded-2xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-center space-y-1 text-xs text-sky-900">
                                  <p className="font-bold text-sky-800">
                                    Esperando señal webhook de Bold
                                  </p>
                                  <p>
                                    Cuando Bold confirme el pago, esta factura cambiará
                                    automáticamente a Ya pagada; si fue rechazado, podrás intentar
                                    nuevamente.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDismissedPendingByInvoice((prev) => ({
                                        ...prev,
                                        [item.id]: Date.now(),
                                      }));
                                      setActiveWaitingIds((prev) => {
                                        const next = { ...prev };
                                        delete next[item.id];
                                        return next;
                                      });
                                      setBoldReturnNotice(null);
                                    }}
                                    className="inline-block pt-0.5 text-[11px] font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2 cursor-pointer"
                                  >
                                    ¿Cerraste Bold sin pagar? Volver a intentar
                                  </button>
                                </div>
                              )}

                              {isDeniedByWebhook && (
                                <div className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-center space-y-0.5 text-xs text-red-900">
                                  <p className="font-bold text-red-800">
                                    Pago negado o rechazado por Bold
                                  </p>
                                  <p>
                                    La factura sigue pendiente. Puedes intentar el pago nuevamente.
                                  </p>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-center gap-2.5">
                                {!effectiveIsPaid && !isWaitingWebhook && (
                                  <BoldPayButton
                                    invoice={effectiveInvoice}
                                    amountCop={breakdown.totalCop}
                                    onCheckoutStarted={handleBoldCheckoutStarted}
                                    onError={(message) =>
                                      setPayErrorByInvoice((prev) => ({
                                        ...prev,
                                        [item.id]: message,
                                      }))
                                    }
                                    onClearError={() =>
                                      setPayErrorByInvoice((prev) => {
                                        if (!prev[item.id]) return prev;
                                        const next = { ...prev };
                                        delete next[item.id];
                                        return next;
                                      })
                                    }
                                  />
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDownloadInvoice(effectiveInvoice, effectiveIsPaid)
                                  }
                                  disabled={isDownloading}
                                  aria-label="Descargar factura en PDF"
                                  title="Descargar factura en PDF"
                                  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-full bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Download
                                    className={`w-4 h-4 text-on-brand ${
                                      isDownloading ? 'animate-pulse' : ''
                                    }`}
                                  />
                                  <span>{isDownloading ? 'Generando...' : 'Descargar PDF'}</span>
                                </button>
                              </div>

                              {payError && (
                                <p
                                  role="alert"
                                  className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-start gap-2"
                                >
                                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                                  <span>{payError}</span>
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-[28px] border border-border-subtle bg-surface-secondary p-6 text-center space-y-2">
              <p className="text-sm font-bold text-ink">
                No se encontraron facturas registradas para la cédula {searchedCedula}.
              </p>
              <p className="text-xs text-ink-muted">
                Si consideras que debes tener un registro activo, comunícate con nuestra área
                administrativa al teléfono {phoneMain} o al correo {emailAdmin}.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PublicPazYSalvoPanel({
  emailAdmin,
  phoneMain,
}: {
  emailAdmin: string;
  phoneMain: string;
}) {
  const [cedulaInput, setCedulaInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchedCedula, setSearchedCedula] = useState<string | null>(null);
  const [items, setItems] = useState<PazYSalvoRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanCedula = cedulaInput.replace(/\D/g, '');
    if (!CEDULA_REGEX.test(cleanCedula)) {
      setErrorMsg('Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).');
      return;
    }

    setLoading(true);
    setSearchedCedula(cleanCedula);
    setItems([]);
    setExpandedId(null);

    try {
      const results = await getPublicPazYSalvosByCedulaFromFirestore(cleanCedula);
      setItems(results);
    } catch {
      setErrorMsg('No se pudo consultar tu Paz y Salvo en este momento. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-5 sm:space-y-7">
      <div className="space-y-1.5 text-center">
        <h2 className="text-[1.25rem] sm:text-2xl font-extrabold text-ink tracking-tight">Paz y Salvo</h2>
        <p className="text-[14px] sm:text-[15px] text-ink-muted leading-relaxed">
          Ingresa tu cédula para descargar tus certificados.
        </p>
      </div>

      <form
        onSubmit={handleLookup}
        className="rounded-xl border border-border-subtle bg-surface-secondary p-5 sm:p-7 space-y-3.5"
        noValidate
      >
        <label
          htmlFor="consulta-paz-cedula"
          className="block text-sm font-semibold text-ink"
        >
          Número de cédula
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="consulta-paz-cedula"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={cedulaInput}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey) return;
              const allowedKeys = [
                'Backspace',
                'Delete',
                'Tab',
                'Enter',
                'Escape',
                'ArrowLeft',
                'ArrowRight',
                'Home',
                'End',
              ];
              if (!allowedKeys.includes(e.key) && !/^[0-9]$/.test(e.key)) {
                e.preventDefault();
              }
            }}
            onChange={(e) => setCedulaInput(e.target.value.replace(/\D/g, '').slice(0, 15))}
            className="flex-1 min-h-[50px] px-4 py-3 rounded-lg bg-surface border border-border-subtle text-base text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[50px] px-6 py-3 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm sm:text-base font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Search className="w-4 h-4 text-on-brand" />
            <span>{loading ? 'Consultando...' : 'Consultar Paz y Salvo'}</span>
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-700 flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}
      </form>

      {searchedCedula && !loading && !errorMsg && (
        <div className="space-y-4">
          {items.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <p className="text-xs font-semibold text-ink-muted">Documento consultado</p>
                  <p className="text-base font-extrabold text-ink tabular-nums">
                    C.C. {searchedCedula}
                  </p>
                </div>
                <p className="text-xs font-semibold text-brand tabular-nums">
                  {items.length}{' '}
                  {items.length === 1 ? 'certificado disponible' : 'certificados disponibles'}
                </p>
              </div>

              <div className="space-y-3">
                {items.map((item) => {
                  const isExpanded = expandedId === item.id;
                  const safeHref = sanitizeExternalUrl(item.downloadUrl);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border-subtle bg-surface overflow-hidden transition-colors"
                    >
                      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-semibold text-brand tabular-nums">
                            Registro N.º {item.registrationNumber}
                          </p>
                          <h3 className="text-base font-bold text-ink">{item.name}</h3>
                          {item.description && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : item.id)}
                              aria-expanded={isExpanded}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-brand transition-colors cursor-pointer pt-0.5"
                            >
                              <span>
                                {isExpanded ? 'Ocultar descripción' : 'Ver descripción'}
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>

                        {safeHref !== '#' && (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-xs sm:text-sm font-semibold transition-colors shrink-0 whitespace-nowrap"
                          >
                            <Download className="w-4 h-4 text-on-brand" />
                            <span>Descargar Paz y Salvo</span>
                          </a>
                        )}
                      </div>

                      {item.description && isExpanded && (
                        <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-border-subtle bg-surface-secondary text-xs sm:text-sm text-ink-muted leading-relaxed">
                          {item.description}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary p-6 text-center space-y-2">
              <p className="text-sm font-bold text-ink">
                No se encontraron certificados de Paz y Salvo para la cédula {searchedCedula}.
              </p>
              <p className="text-xs text-ink-muted">
                Si consideras que debes tener un paz y salvo disponible, comunícate con nuestra
                área administrativa al teléfono {phoneMain} o al correo {emailAdmin}.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function TramitesPage() {
  const media = getMediaData();
  const org = getOrgData();
  const [activePanel, setActivePanel] = useState<TramitesPanelId>('consulta-pagos');
  const [adminOpen, setAdminOpen] = useState(false);
  const [donationReturnNotice, setDonationReturnNotice] = useState<DonationReturnStatus | null>(
    null
  );
  const panelContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, '') as TramitesPanelId;
      if (VALID_PANELS.has(hash)) {
        setActivePanel(hash);
      }
    };
    syncFromHash();

    const params = new URLSearchParams(window.location.search);
    const boldOrderId = (params.get('bold-order-id') || '').trim().toUpperCase();
    if (params.get('bold_donation') === '1' || boldOrderId.startsWith('DON-ULEP-')) {
      const txStatus = (params.get('bold-tx-status') || '').trim().toLowerCase();
      setActivePanel('donaciones');
      if (txStatus === 'approved') {
        setDonationReturnNotice({
          tone: 'ok',
          text: '¡Gracias por tu generosidad! Tu donación fue aprobada a través de Bold.',
        });
      } else if (txStatus === 'rejected' || txStatus === 'failed') {
        setDonationReturnNotice({
          tone: 'err',
          text: 'La transacción en Bold no se pudo completar. Puedes intentar nuevamente cuando lo desees.',
        });
      } else if (txStatus === 'pending' || txStatus === 'processing') {
        setDonationReturnNotice({
          tone: 'warn',
          text: 'Tu donación está pendiente de confirmación bancaria en Bold. ¡Muchas gracias por apoyar a La Fundación ULEP!',
        });
      } else {
        setDonationReturnNotice({
          tone: 'ok',
          text: 'Gracias por utilizar el botón de donaciones Bold de La Fundación ULEP.',
        });
      }
      window.history.replaceState(null, '', `${window.location.pathname}#donaciones`);
    }

    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const handleSelectPanel = (
    e: React.MouseEvent<HTMLAnchorElement>,
    panelId: TramitesPanelId
  ) => {
    e.preventDefault();
    setActivePanel(panelId);
    window.history.replaceState(null, '', `#${panelId}`);
  };

  const serviceTabs: {
    id: TramitesPanelId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'consulta-pagos', label: 'Pagos', icon: ReceiptText },
    { id: 'paz-y-salvo', label: 'Paz y Salvo', icon: FileCheck2 },
    { id: 'donaciones', label: 'Donaciones', icon: HeartHandshake },
    { id: 'pqrs', label: 'PQRS', icon: FileText },
    { id: 'preguntas-frecuentes', label: 'Preguntas', icon: HelpCircle }
  ];

  const tramitesSubHeader = (
    <div className="w-full bg-surface-secondary/95 border-t border-border-subtle">
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-6">
        <nav
          aria-label="Servicios en línea"
          className="flex items-stretch justify-start sm:justify-center gap-1 sm:gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {serviceTabs.map(({ id, label, icon: Icon }) => {
            const isActive = activePanel === id;
            return (
              <a
                key={id}
                id={id}
                href={`#${id}`}
                onClick={(e) => handleSelectPanel(e, id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex items-center justify-center gap-1.5 sm:gap-2 min-h-[44px] sm:min-h-[48px] px-3 sm:px-4 text-[13px] sm:text-sm whitespace-nowrap shrink-0 transition-all cursor-pointer border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${
                  isActive
                    ? 'border-b-brand text-brand font-bold bg-surface'
                    : 'border-b-transparent text-brand-dark/80 hover:text-brand hover:bg-surface/60 font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    isActive ? 'text-brand' : 'text-ink-muted'
                  }`}
                />
                <span>{label}</span>
              </a>
            );
          })}
        </nav>
      </div>
    </div>
  );

  return (
    <SiteLayout subHeader={tramitesSubHeader}>
      <main className="relative overflow-hidden w-full flex-1 bg-surface-secondary">
        <img
          src={withBase(media.patternBg)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none hidden sm:block absolute left-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain opacity-[0.08] mix-blend-multiply"
        />
        <img
          src={withBase(media.patternBg)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.08] mix-blend-multiply"
        />
        <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-10">
          <div className="text-center max-w-2xl mx-auto mb-5 sm:mb-6">
            <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl font-extrabold text-ink tracking-tight text-balance">
              Trámites <span className="text-brand">y</span> Servicios en Línea
            </h1>
            <div
              aria-hidden="true"
              className="w-12 sm:w-16 h-1 rounded-full bg-brand-gradient mx-auto mt-3"
            />
            <p className="text-[14.5px] sm:text-base text-ink-muted mt-3 leading-relaxed">
              Gestiona tus solicitudes institucionales desde un solo espacio.{' '}
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="text-xs font-semibold text-brand hover:text-brand-hover transition-colors cursor-pointer bg-transparent border-0 p-0 align-baseline"
              >
                login
              </button>
            </p>
          </div>

          {/* Spacious Minimalist Workspace */}
          <div
            ref={panelContainerRef}
            className="w-full rounded-2xl border border-border-subtle bg-surface overflow-hidden shadow-sm"
          >
            {/* Spacious Top-Centered Active Panel */}
            <div className="p-4 sm:p-8 lg:p-12 min-h-[500px] sm:min-h-[640px] flex flex-col items-center justify-start">
              {activePanel === 'consulta-pagos' && (
                <ErrorBoundary>
                  <PublicConsultaPagosPanel
                    emailAdmin={org.emailAdmin}
                    phoneMain={org.phoneMain}
                    nit={org.nit}
                    addressShort={org.addressShort}
                    logoUrl={withBase(media.logoPrimary)}
                  />
                </ErrorBoundary>
              )}

              {activePanel === 'paz-y-salvo' && (
                <ErrorBoundary>
                  <PublicPazYSalvoPanel
                    emailAdmin={org.emailAdmin}
                    phoneMain={org.phoneMain}
                  />
                </ErrorBoundary>
              )}

              {activePanel === 'donaciones' && (
                <div className="w-full max-w-5xl mx-auto space-y-8">
                  <div className="text-center max-w-2xl mx-auto space-y-2">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-brand-dark tracking-tight">
                      Donaciones
                    </h2>
                    <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                      Apoya nuestros programas de formación educativa donando en línea el valor que
                      desees con Bold o escaneando nuestro código QR.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                    {/* Bold Custom-Amount Donation Plugin */}
                    <div className="lg:col-span-7">
                      <BoldDonationWidget
                        returnNotice={donationReturnNotice}
                        onDismissReturnNotice={() => setDonationReturnNotice(null)}
                      />
                    </div>

                    {/* QR Code & Donation Certificates Column */}
                    <div className="lg:col-span-5 space-y-4">
                      <div className="rounded-2xl border border-border-subtle bg-surface-secondary/60 p-5 flex flex-col items-center gap-3.5 text-center">
                        <div className="space-y-0.5">
                          <h3 className="text-sm font-bold text-brand-dark">
                            O escanea con QR Bre-B
                          </h3>
                          <p className="text-xs text-ink-muted">
                            Desde la app de tu banco o billetera digital
                          </p>
                        </div>

                        <div className="w-full max-w-[260px] rounded-xl border border-border-subtle bg-white p-2 overflow-hidden">
                          <img
                            src={withBase('/assets/aistudio/IMG_1797019804416_3f542513.png')}
                            alt="Código QR Bold Bre-B para donaciones a La Fundación ULEP (@bold902050377)"
                            className="w-full h-auto rounded-lg object-contain block"
                          />
                        </div>

                        <a
                          href={withBase('/assets/aistudio/IMG_1797019804416_3f542513.png')}
                          download="QR_Donaciones_Fundacion_ULEP.png"
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary text-xs font-semibold text-ink hover:text-brand transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-brand" />
                          <span>Descargar QR</span>
                        </a>
                      </div>

                      <div className="rounded-xl border border-border-subtle bg-surface-secondary/60 p-4 text-left">
                        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                          <Mail className="w-4 h-4 text-brand shrink-0" />
                          <span>Certificados de donación</span>
                        </div>
                        <a
                          href={`mailto:${org.emailAdmin}`}
                          className="mt-1.5 block text-xs sm:text-sm text-brand hover:text-brand-hover hover:underline break-all"
                        >
                          {org.emailAdmin}
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activePanel === 'pqrs' && (
                <div className="w-full max-w-5xl mx-auto">
                  <PqrsInlinePanel />
                </div>
              )}

              {activePanel === 'preguntas-frecuentes' && (
                <div className="w-full max-w-4xl mx-auto space-y-6">
                  <h2 className="text-xl sm:text-2xl font-bold text-ink text-center">
                    Preguntas Frecuentes
                  </h2>
                  <FaqAccordionContent />
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <ErrorBoundary>
        <AdminPortalOverlay
          isOpen={adminOpen}
          onClose={() => setAdminOpen(false)}
        />
      </ErrorBoundary>
    </SiteLayout>
  );
}
