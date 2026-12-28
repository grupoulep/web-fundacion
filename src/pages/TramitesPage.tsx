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
  Lock,
  Loader2,
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import PqrsInlinePanel from '../components/PqrsInlinePanel';
import ErrorBoundary from '../components/ErrorBoundary';
import AdminPortalOverlay from '../components/AdminPortalOverlay';
import BoldPayButton from '../components/BoldPayButton';
import BoldDonationWidget, {
  type DonationReturnStatus,
} from '../components/BoldDonationWidget';
import {
  resolveApiUrl,
  resolveSupabaseEdgeFunction,
  shouldUseSameOriginApi,
} from '../lib/apiUrl';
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
import {
  getBillingSettingsFromSupabase,
  getPublicBoldStatusByCedulaFromSupabase,
  getPublicPaymentsByCedulaFromSupabase,
  getPublicPazYSalvosByCedulaFromSupabase,
} from '../security/supabaseTramites';
import {
  calculateInvoiceBreakdown,
  DEFAULT_BILLING_SETTINGS,
} from '../utils/billingCalc';
import { downloadInvoicePdf } from '../utils/invoicePdf';
import {
  clearVirtualSearchParams,
  getCurrentVirtualRoute,
  subscribeVirtualRoute,
  updateVirtualHash,
} from '../security/navigation';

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

async function verifyBoldTransactionStatus(orderId: string): Promise<{
  found: boolean;
  status: 'APPROVED' | 'REJECTED' | 'PENDING' | 'VOIDED' | 'EXPIRED';
  cedula?: string;
  reference?: string;
  paymentMethod?: string;
} | null> {
  const cleanId = orderId.trim();
  if (!cleanId) return null;

  const callLocalApi = async () => {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/bold/transactions/${encodeURIComponent(cleanId)}`),
        { cache: 'no-store' }
      );
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.toLowerCase().includes('application/json')) return null;
      return (await res.json()) as {
        found?: boolean;
        status?: 'APPROVED' | 'REJECTED' | 'PENDING' | 'VOIDED' | 'EXPIRED';
        cedula?: string;
        reference?: string;
        paymentMethod?: string;
      };
    } catch {
      return null;
    }
  };

  const callEdgeVerify = async () => {
    const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
    if (!edgeFn) return null;
    try {
      const res = await fetch(edgeFn.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: edgeFn.anonKey,
          Authorization: `Bearer ${edgeFn.anonKey}`,
        },
        body: JSON.stringify({ mode: 'verify', orderId: cleanId }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.toLowerCase().includes('application/json')) return null;
      return (await res.json()) as {
        found?: boolean;
        status?: 'APPROVED' | 'REJECTED' | 'PENDING' | 'VOIDED' | 'EXPIRED';
        cedula?: string;
        reference?: string;
        paymentMethod?: string;
      };
    } catch {
      return null;
    }
  };

  const preferEdge =
    !shouldUseSameOriginApi() && Boolean(resolveSupabaseEdgeFunction('bold-checkout-config'));
  const data = preferEdge
    ? (await callEdgeVerify()) ?? (await callLocalApi())
    : (await callLocalApi()) ?? (await callEdgeVerify());

  if (!data?.found || !data.status) return null;
  return {
    found: true,
    status: data.status,
    cedula: data.cedula,
    reference: data.reference,
    paymentMethod: data.paymentMethod,
  };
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
    if (isSupabaseConfigured) return;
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
      const emptyBoldStatus = {
        approved: [] as BoldWebhookRecord[],
        inProcess: [] as BoldWebhookRecord[],
        cancelled: [] as BoldWebhookRecord[],
      };

      const [payments, boldStatusApi, boldStatusSupabase, liveBillingSettings] =
        await Promise.all([
          isSupabaseConfigured
            ? getPublicPaymentsByCedulaFromSupabase(cleanCedula)
            : getPublicPaymentsByCedulaFromFirestore(cleanCedula),
          fetchPublicBoldWebhookStatus(cleanCedula),
          isSupabaseConfigured
            ? getPublicBoldStatusByCedulaFromSupabase(cleanCedula).catch(() => emptyBoldStatus)
            : Promise.resolve(emptyBoldStatus),
          isSupabaseConfigured
            ? getBillingSettingsFromSupabase().catch(() => ({ ...DEFAULT_BILLING_SETTINGS }))
            : getBillingSettingsFromFirestore().catch(() => ({ ...DEFAULT_BILLING_SETTINGS })),
        ]);

      const mergedApproved = dedupeBoldRecords([
        ...boldStatusApi.approved,
        ...boldStatusSupabase.approved,
      ]);
      const mergedInProcess = dedupeBoldRecords([
        ...boldStatusApi.inProcess,
        ...boldStatusSupabase.inProcess,
      ]);
      const mergedCancelled = dedupeBoldRecords([
        ...boldStatusApi.cancelled,
        ...boldStatusSupabase.cancelled,
      ]);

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
        } else if (syncedPayments.length > 0) {
          setSelectedInvoiceId(syncedPayments[0].id);
        }
      } else if (syncedPayments.length > 0) {
        const firstUnpaid = syncedPayments.find((item) => !item.isPaid);
        setSelectedInvoiceId((firstUnpaid || syncedPayments[0]).id);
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
        const emptyBoldStatus = {
          approved: [] as BoldWebhookRecord[],
          inProcess: [] as BoldWebhookRecord[],
          cancelled: [] as BoldWebhookRecord[],
        };

        // Reconcile pending Bold orders against Bold's REST API every ~5 seconds
        if (ticks % 2 === 1) {
          const pendingOrderIds = Array.from(
            new Set(
              waitingInvoices
                .map((inv) => findLatestMatching(inv, boldInProcessList, true)?.paymentLinkId)
                .filter((id): id is string => Boolean(id && id.trim()))
            )
          ).slice(0, 2);
          if (pendingOrderIds.length > 0) {
            await Promise.all(pendingOrderIds.map((oid) => verifyBoldTransactionStatus(oid)));
          }
        }

        const [apiStatus, sbStatus] = await Promise.all([
          fetchPublicBoldWebhookStatus(searchedCedula),
          isSupabaseConfigured
            ? getPublicBoldStatusByCedulaFromSupabase(searchedCedula).catch(() => emptyBoldStatus)
            : Promise.resolve(emptyBoldStatus),
        ]);
        if (!active) return;

        const nextApproved = dedupeBoldRecords([...apiStatus.approved, ...sbStatus.approved]);
        const nextInProcess = dedupeBoldRecords([...apiStatus.inProcess, ...sbStatus.inProcess]);
        const nextCancelled = dedupeBoldRecords([...apiStatus.cancelled, ...sbStatus.cancelled]);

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
    const virtualSearch = getCurrentVirtualRoute().search || window.location.search;
    const params = new URLSearchParams(virtualSearch);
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

    clearVirtualSearchParams();
    updateVirtualHash('consulta-pagos');

    if (CEDULA_REGEX.test(resolvedCedula)) {
      setCedulaInput(resolvedCedula);
      setBoldReturnNotice({
        tone: 'info',
        text: 'Regresaste de Bold. Verificando el estado de confirmación para tu factura...',
      });
      void (async () => {
        if (boldOrderId) {
          await verifyBoldTransactionStatus(boldOrderId);
        }
        await runLookup(resolvedCedula, resolvedRef);
      })();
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

  const activeInvoice =
    results.find((item) => item.id === selectedInvoiceId) || results[0] || null;

  const activeDetails = activeInvoice
    ? (() => {
        const webhookState = getInvoiceWebhookState(activeInvoice);
        const overdue =
          !webhookState.effectiveIsPaid &&
          !webhookState.isWaitingWebhook &&
          activeInvoice.hasDueDate &&
          DATE_REGEX.test(activeInvoice.dueDate) &&
          activeInvoice.dueDate < todayStamp;
        const breakdown = calculateInvoiceBreakdown(
          activeInvoice.amount,
          webhookState.effectiveIsPaid,
          billingSettings,
          webhookState.effectiveIsPaid ? webhookState.approvedMatch?.amountDisplay : undefined
        );
        const effectiveInvoice: PaymentRecord = {
          ...activeInvoice,
          amount: breakdown.totalDisplay !== '—' ? breakdown.totalDisplay : activeInvoice.amount,
        };
        return {
          invoice: activeInvoice,
          effectiveInvoice,
          breakdown,
          overdue,
          payError: payErrorByInvoice[activeInvoice.id] || '',
          isDownloading: downloadingInvoiceId === activeInvoice.id,
          ...webhookState,
        };
      })()
    : null;

  return (
    <div className="w-full max-w-4xl mx-auto">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Bold Official-Style Checkout Header */}
        <div className="bg-[#121E6C] text-white px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-11 w-11 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0">
              <img
                src={logoUrl}
                alt="La Fundación ULEP"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
                Botón de Pagos en Línea
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs text-white/80">
              <Lock className="w-3.5 h-3.5 text-[#FF2947] shrink-0" />
              <span className="whitespace-nowrap">Pago seguro</span>
            </div>
          </div>
        </div>

        {/* Step 1: Cedula Verification Strip */}
        <form
          onSubmit={handleLookup}
          className="px-5 sm:px-8 py-5 sm:py-6 bg-[#F8FAFC] border-b border-slate-200 space-y-2.5"
          noValidate
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label
              htmlFor="consulta-cedula"
              className="text-xs sm:text-sm font-bold text-[#121E6C]"
            >
              Ingresa tu número de cédula para consultar y pagar
            </label>
            <span className="text-xs text-slate-500">Solo dígitos, sin puntos ni espacios</span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="consulta-cedula"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              placeholder="Ej. 1020304050"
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
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-base font-medium text-slate-900 placeholder:text-slate-400 tabular-nums transition-all duration-150 focus:outline-none focus:border-[#121E6C] focus:ring-4 focus:ring-[#121E6C]/10"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-2.5 rounded-xl bg-[#121E6C] hover:bg-[#1B2B8F] disabled:opacity-60 text-white text-sm sm:text-base font-bold transition-all duration-150 active:scale-[0.99] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2947] focus-visible:ring-offset-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 text-white animate-spin shrink-0" />
              ) : (
                <Search className="w-4 h-4 text-[#FF2947] shrink-0" />
              )}
              <span>{loading ? 'Consultando...' : 'Consultar facturas'}</span>
            </button>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs sm:text-sm font-medium text-red-700 flex items-center gap-1.5 pt-1"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </p>
          )}
        </form>

        {/* Live Bold Webhook Return Banner */}
        {boldReturnNotice && (
          <div
            role="status"
            className={`px-5 sm:px-8 py-3.5 border-b text-xs sm:text-sm flex items-start gap-2.5 ${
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
            <span className="font-medium">{boldReturnNotice.text}</span>
          </div>
        )}

        {/* Initial Guided Flow (before any lookup) */}
        {!searchedCedula && !loading && (
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <div className="p-5 sm:p-6 space-y-1">
              <p className="text-xs font-bold text-[#FF2947] tabular-nums">01. Verifica</p>
              <p className="text-sm font-bold text-[#121E6C]">Consulta tu cédula</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Visualiza al instante tus facturas registradas y el saldo exacto a pagar.
              </p>
            </div>
            <div className="p-5 sm:p-6 space-y-1">
              <p className="text-xs font-bold text-[#FF2947] tabular-nums">02. Paga en Bold</p>
              <p className="text-sm font-bold text-[#121E6C]">Valor exacto bloqueado</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                El botón envía el valor exacto de tu factura a la pasarela de Bold con PSE, tarjetas
                o Nequi.
              </p>
            </div>
            <div className="p-5 sm:p-6 space-y-1">
              <p className="text-xs font-bold text-[#FF2947] tabular-nums">03. Confirmación</p>
              <p className="text-sm font-bold text-[#121E6C]">Actualización automática</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Al recibir la señal webhook de Bold, tu factura cambia automáticamente a Ya pagada.
              </p>
            </div>
          </div>
        )}

        {/* Lookup Results Integrated as Bold Payment Checkout */}
        {searchedCedula && !loading && !errorMsg && (
          <div>
            {results.length > 0 && activeDetails ? (
              <div>
                {/* Multi-invoice selector bar (only shown when more than 1 invoice exists) */}
                {results.length > 1 && (
                  <div className="border-b border-slate-200 bg-white">
                    <div className="px-5 sm:px-8 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="font-semibold text-[#121E6C] tabular-nums">
                        {results.length} facturas encontradas para C.C. {searchedCedula}
                      </span>
                      <span>Selecciona una factura</span>
                    </div>
                    <div className="divide-y divide-slate-200">
                      {results.map((item) => {
                        const isSelected = activeDetails.invoice.id === item.id;
                        const rowWebhook = getInvoiceWebhookState(item);
                        const rowOverdue =
                          !rowWebhook.effectiveIsPaid &&
                          !rowWebhook.isWaitingWebhook &&
                          item.hasDueDate &&
                          DATE_REGEX.test(item.dueDate) &&
                          item.dueDate < todayStamp;
                        const rowBreakdown = calculateInvoiceBreakdown(
                          item.amount,
                          rowWebhook.effectiveIsPaid,
                          billingSettings,
                          rowWebhook.effectiveIsPaid
                            ? rowWebhook.approvedMatch?.amountDisplay
                            : undefined
                        );

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedInvoiceId(item.id)}
                            aria-pressed={isSelected}
                            className={`w-full text-left px-5 sm:px-8 py-3.5 transition-colors cursor-pointer flex items-center justify-between gap-4 ${
                              isSelected
                                ? 'bg-[#EEF2FF]/75'
                                : 'bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p
                                className={`text-sm font-bold truncate ${
                                  isSelected ? 'text-[#121E6C]' : 'text-slate-900'
                                }`}
                              >
                                {item.concept || `Factura N.º ${item.reference}`}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
                                <span
                                  className={`font-semibold ${
                                    rowWebhook.effectiveIsPaid
                                      ? 'text-emerald-700'
                                      : rowWebhook.isWaitingWebhook
                                        ? 'text-sky-700'
                                        : rowWebhook.isDeniedByWebhook || rowOverdue
                                          ? 'text-red-700'
                                          : 'text-amber-700'
                                  }`}
                                >
                                  {rowWebhook.effectiveIsPaid
                                    ? 'Ya pagada'
                                    : rowWebhook.isWaitingWebhook
                                      ? 'Esperando señal de Bold'
                                      : rowWebhook.isDeniedByWebhook
                                        ? 'Pago negado por Bold'
                                        : rowOverdue
                                          ? 'En mora'
                                          : 'Pendiente'}
                                </span>
                                <span aria-hidden="true" className="text-slate-400">
                                  ·
                                </span>
                                <span className="text-slate-500 tabular-nums">
                                  Ref. {item.reference}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {rowBreakdown.totalDisplay && rowBreakdown.totalDisplay !== '—' && (
                                <span className="text-sm sm:text-base font-extrabold text-[#121E6C] tabular-nums">
                                  {rowBreakdown.totalDisplay}
                                </span>
                              )}
                              <span
                                className={`text-xs font-semibold whitespace-nowrap ${
                                  isSelected ? 'text-[#FF2947]' : 'text-slate-400'
                                }`}
                              >
                                {isSelected ? 'Activa' : 'Seleccionar'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Active Invoice Two-Column Bold Checkout Panel */}
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white">
                  {/* Left: Clean Invoice Summary */}
                  <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-between gap-6">
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                          <span className="font-mono font-semibold text-slate-700">
                            Factura N.º {activeDetails.invoice.reference}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>C.C. {activeDetails.invoice.cedula}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {activeDetails.invoice.hasDueDate && activeDetails.invoice.dueDate
                              ? `Vence ${formatSpanishDate(activeDetails.invoice.dueDate)}`
                              : 'Sin fecha límite'}
                          </span>
                        </div>

                        <h3 className="text-xl sm:text-2xl font-extrabold text-[#121E6C] tracking-tight text-balance">
                          {activeDetails.invoice.concept ||
                            `Factura N.º ${activeDetails.invoice.reference}`}
                        </h3>

                        <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold pt-0.5">
                          {activeDetails.effectiveIsPaid ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          ) : activeDetails.isWaitingWebhook ? (
                            <Clock className="w-4 h-4 text-sky-700 shrink-0" />
                          ) : activeDetails.isDeniedByWebhook || activeDetails.overdue ? (
                            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                          ) : (
                            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                          )}
                          <span
                            className={
                              activeDetails.effectiveIsPaid
                                ? 'text-emerald-700'
                                : activeDetails.isWaitingWebhook
                                  ? 'text-sky-700'
                                  : activeDetails.isDeniedByWebhook || activeDetails.overdue
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                            }
                          >
                            {activeDetails.effectiveIsPaid
                              ? activeDetails.approvedMatch
                                ? 'Ya pagada · Confirmada por Bold'
                                : 'Ya pagada'
                              : activeDetails.isWaitingWebhook
                                ? 'Esperando señal webhook de Bold'
                                : activeDetails.isDeniedByWebhook
                                  ? 'Pago negado por Bold'
                                  : activeDetails.overdue
                                    ? 'En mora'
                                    : 'Pendiente de pago'}
                          </span>
                        </div>
                      </div>

                      {/* Hairline-Divided Breakdown Table */}
                      <dl className="divide-y divide-slate-100 border-t border-slate-200 text-xs sm:text-sm">
                        <div className="py-2.5 flex items-baseline justify-between gap-4">
                          <dt className="text-slate-500">Entidad</dt>
                          <dd className="font-semibold text-slate-900 text-right">
                            La Fundación ULEP
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-baseline justify-between gap-4">
                          <dt className="text-slate-500">
                            {activeDetails.effectiveIsPaid
                              ? 'Fecha de confirmación'
                              : 'Fecha de registro'}
                          </dt>
                          <dd className="font-medium text-slate-800 tabular-nums text-right">
                            {formatReceiptDateTime(
                              activeDetails.effectiveIsPaid
                                ? activeDetails.approvedMatch?.transactionDate ||
                                    activeDetails.invoice.updatedAt ||
                                    activeDetails.invoice.createdAt
                                : activeDetails.invoice.createdAt || activeDetails.invoice.updatedAt
                            )}
                          </dd>
                        </div>

                        {!activeDetails.effectiveIsPaid &&
                          activeDetails.breakdown.hasChargesApplied && (
                            <>
                              <div className="py-2.5 flex items-baseline justify-between gap-4">
                                <dt className="text-slate-500">Subtotal factura</dt>
                                <dd className="font-medium text-slate-800 tabular-nums text-right">
                                  {activeDetails.breakdown.baseDisplay}
                                </dd>
                              </div>
                              {activeDetails.breakdown.taxCop > 0 && (
                                <div className="py-2.5 flex items-baseline justify-between gap-4">
                                  <dt className="text-slate-500">
                                    {billingSettings.taxLabel || 'Impuesto'}
                                    {billingSettings.taxPercent > 0
                                      ? ` (${billingSettings.taxPercent}%)`
                                      : ''}
                                  </dt>
                                  <dd className="font-medium text-slate-800 tabular-nums text-right">
                                    {activeDetails.breakdown.taxDisplay}
                                  </dd>
                                </div>
                              )}
                              {activeDetails.breakdown.boldFeeCop > 0 && (
                                <div className="py-2.5 flex items-baseline justify-between gap-4">
                                  <dt className="text-slate-500">
                                    Cobro Bold
                                    {billingSettings.boldPercent > 0
                                      ? ` (${billingSettings.boldPercent}%)`
                                      : ''}
                                  </dt>
                                  <dd className="font-medium text-slate-800 tabular-nums text-right">
                                    {activeDetails.breakdown.boldFeeDisplay}
                                  </dd>
                                </div>
                              )}
                            </>
                          )}

                        {activeDetails.effectiveIsPaid && activeDetails.approvedMatch && (
                          <div className="py-2.5 flex items-baseline justify-between gap-4">
                            <dt className="text-slate-500">Señal Bold</dt>
                            <dd className="font-semibold text-emerald-700 text-right">
                              Aprobada
                              {activeDetails.approvedMatch.paymentMethod
                                ? ` · ${activeDetails.approvedMatch.paymentMethod}`
                                : ''}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                      <span className="truncate">
                        {addressShort} · Tel. {phoneMain}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadInvoice(
                            activeDetails.effectiveInvoice,
                            activeDetails.effectiveIsPaid
                          )
                        }
                        disabled={activeDetails.isDownloading}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:border-[#121E6C] hover:text-[#121E6C] disabled:opacity-60 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {activeDetails.isDownloading ? 'Generando PDF...' : 'Descargar PDF'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Right: Integrated Bold Payment Action Column */}
                  <div className="lg:col-span-5 p-5 sm:p-8 bg-[#FAFBFD] flex flex-col justify-between gap-6">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-500">
                        {activeDetails.effectiveIsPaid
                          ? 'Total pagado'
                          : 'Valor exacto a pagar en Bold'}
                      </p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl sm:text-4xl font-extrabold text-[#121E6C] tracking-tight tabular-nums">
                          {activeDetails.breakdown.totalDisplay}
                        </span>
                        <span className="text-xs font-bold text-slate-500">COP</span>
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      {activeDetails.effectiveIsPaid && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-1.5 text-xs sm:text-sm text-emerald-900">
                          <p className="font-bold text-emerald-800 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span>Factura ya pagada</span>
                          </p>
                          <p className="text-xs text-emerald-800/90 leading-relaxed">
                            {activeDetails.approvedMatch
                              ? `Pago aprobado y confirmado automáticamente por señal webhook de Bold${
                                  activeDetails.approvedMatch.paymentMethod
                                    ? ` (${activeDetails.approvedMatch.paymentMethod})`
                                    : ''
                                }.`
                              : 'Esta factura se encuentra registrada como pagada.'}
                          </p>
                        </div>
                      )}

                      {activeDetails.isWaitingWebhook && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-2 text-xs text-sky-900">
                          <p className="font-bold text-sky-900 flex items-center gap-2 text-sm">
                            <Loader2 className="w-4 h-4 text-sky-700 animate-spin shrink-0" />
                            <span>Esperando señal de Bold</span>
                          </p>
                          <p className="leading-relaxed text-sky-800">
                            Cuando Bold confirme el pago por webhook, esta factura pasará
                            automáticamente a Ya pagada; si fue rechazado, podrás intentar de nuevo.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setDismissedPendingByInvoice((prev) => ({
                                ...prev,
                                [activeDetails.invoice.id]: Date.now(),
                              }));
                              setActiveWaitingIds((prev) => {
                                const next = { ...prev };
                                delete next[activeDetails.invoice.id];
                                return next;
                              });
                              setBoldReturnNotice(null);
                            }}
                            className="inline-block pt-1 text-xs font-semibold text-sky-800 hover:text-sky-950 underline underline-offset-2 cursor-pointer"
                          >
                            ¿Cerraste Bold sin pagar? Volver a intentar
                          </button>
                        </div>
                      )}

                      {activeDetails.isDeniedByWebhook && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-0.5 text-xs text-red-900">
                          <p className="font-bold text-red-800 flex items-center gap-1.5">
                            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                            <span>Pago negado por Bold</span>
                          </p>
                          <p className="text-red-800/90">
                            La factura continúa pendiente. Puedes intentar el pago nuevamente.
                          </p>
                        </div>
                      )}

                      {!activeDetails.effectiveIsPaid && !activeDetails.isWaitingWebhook && (
                        <div className="space-y-3">
                          <BoldPayButton
                            invoice={activeDetails.effectiveInvoice}
                            amountCop={activeDetails.breakdown.totalCop}
                            fullWidth
                            onCheckoutStarted={handleBoldCheckoutStarted}
                            onError={(message) =>
                              setPayErrorByInvoice((prev) => ({
                                ...prev,
                                [activeDetails.invoice.id]: message,
                              }))
                            }
                            onClearError={() =>
                              setPayErrorByInvoice((prev) => {
                                if (!prev[activeDetails.invoice.id]) return prev;
                                const next = { ...prev };
                                delete next[activeDetails.invoice.id];
                                return next;
                              })
                            }
                          />

                          <p className="text-xs text-slate-500 leading-relaxed">
                            Se abrirá el botón de pagos oficial de Bold con el valor exacto ya
                            cargado.
                          </p>
                        </div>
                      )}

                      {activeDetails.payError && (
                        <p
                          role="alert"
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-start gap-2"
                        >
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                          <span>{activeDetails.payError}</span>
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500">
                      Medios habilitados: PSE · Tarjetas · Nequi · Botón Bancolombia
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="px-5 sm:px-8 py-10 text-center space-y-2 bg-white">
                <p className="text-sm sm:text-base font-bold text-[#121E6C]">
                  No se encontraron facturas registradas para la cédula {searchedCedula}.
                </p>
                <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
                  Si consideras que debes tener un registro activo, comunícate con nuestra área
                  administrativa al teléfono {phoneMain} o al correo {emailAdmin}.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Unified Bold Trust Footer */}
        <div className="px-5 sm:px-8 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 text-xs text-slate-500">
          <span>PSE · Visa · Mastercard · Amex · Nequi · Bancolombia</span>
        </div>
      </div>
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
      const results = isSupabaseConfigured
        ? await getPublicPazYSalvosByCedulaFromSupabase(cleanCedula)
        : await getPublicPazYSalvosByCedulaFromFirestore(cleanCedula);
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
  const [activePanel, setActivePanel] = useState<TramitesPanelId>(() => {
    const initialHash = (getCurrentVirtualRoute().hash || window.location.hash).replace(
      /^#/,
      ''
    ) as TramitesPanelId;
    return VALID_PANELS.has(initialHash) ? initialHash : 'consulta-pagos';
  });
  const [adminOpen, setAdminOpen] = useState(false);
  const [donationReturnNotice, setDonationReturnNotice] = useState<DonationReturnStatus | null>(
    null
  );
  const panelContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncPanel = (rawHash: string) => {
      const clean = rawHash.replace(/^#/, '') as TramitesPanelId;
      if (VALID_PANELS.has(clean)) {
        setActivePanel(clean);
      }
    };

    const currentRoute = getCurrentVirtualRoute();
    syncPanel(currentRoute.hash || window.location.hash);

    const unsubscribeRoute = subscribeVirtualRoute((nextRoute) => {
      if (nextRoute.page === 'tramites' && nextRoute.hash) {
        syncPanel(nextRoute.hash);
      }
    });

    const params = new URLSearchParams(currentRoute.search || window.location.search);
    const rawOrderId = (params.get('bold-order-id') || '').trim();
    const boldOrderId = rawOrderId.toUpperCase();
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
      if (rawOrderId) {
        void verifyBoldTransactionStatus(rawOrderId).then((verified) => {
          if (!verified) return;
          if (verified.status === 'APPROVED') {
            setDonationReturnNotice({
              tone: 'ok',
              text: '¡Gracias por tu generosidad! Tu donación fue verificada y aprobada en Bold.',
            });
          } else if (verified.status === 'REJECTED' || verified.status === 'VOIDED') {
            setDonationReturnNotice({
              tone: 'err',
              text: 'La transacción en Bold no se pudo completar. Puedes intentar nuevamente cuando lo desees.',
            });
          }
        });
      }
      clearVirtualSearchParams();
      updateVirtualHash('donaciones');
    }

    const handleNativeHashChange = () => syncPanel(window.location.hash);
    window.addEventListener('hashchange', handleNativeHashChange);
    return () => {
      unsubscribeRoute();
      window.removeEventListener('hashchange', handleNativeHashChange);
    };
  }, []);

  const handleSelectPanel = (
    e: React.MouseEvent<HTMLAnchorElement>,
    panelId: TramitesPanelId
  ) => {
    e.preventDefault();
    setActivePanel(panelId);
    updateVirtualHash(panelId);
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
