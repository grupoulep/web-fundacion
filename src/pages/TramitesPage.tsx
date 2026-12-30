import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  CreditCard,
  X,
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
import { notifySiteActivity } from '../lib/activityNotifier';
import { FaqAccordionContent } from './PreguntasFrecuentesPage';
import { withBase } from '../security/paths';
import { getMediaData, getOrgData } from '../security/vault';
import { sanitizeExternalUrl } from '../security/security';
import {
  formatDocumentTypeLabel,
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
import { getPublicBoldStatusByCedulaFromSupabase } from '../security/supabaseTramites';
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
  status?: string;
}

interface BoldReturnNoticeState {
  tone: 'ok' | 'info' | 'err';
  text: string;
}

const BOLD_PENDING_WINDOW_MS = 24 * 60 * 60 * 1000;
const BOLD_AUTO_WAIT_WINDOW_MS = 20 * 60 * 1000;
const BOLD_DISMISSED_STORAGE_KEY = 'ulep_bold_dismissed_v1';

function loadDismissedPendingMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(BOLD_DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveDismissedPendingMap(map: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(BOLD_DISMISSED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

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

function isWithinWindow(rawDate?: string, windowMs = BOLD_PENDING_WINDOW_MS, nowMs = Date.now()): boolean {
  const ts = parseTimestampMs(rawDate);
  if (ts <= 0) return false;
  return nowMs - ts < windowMs;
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
  const [activeOrderIdByInvoice, setActiveOrderIdByInvoice] = useState<Record<string, string>>({});
  const [dismissedPendingByInvoice, setDismissedPendingByInvoice] = useState<
    Record<string, number>
  >(() => loadDismissedPendingMap());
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
    const entryInvId = (entry.invoiceId || '').trim();
    if (entryInvId && entryInvId.toUpperCase() === 'DONACION') return false;
    if (entryInvId && entryInvId === invoice.id) return true;
    // If the Bold record explicitly belongs to a DIFFERENT invoice ID, never cross-match it
    if (entryInvId && invoice.id && entryInvId !== invoice.id) return false;

    const refLower = invoice.reference.trim().toLowerCase();
    const entryRefLower = entry.reference.trim().toLowerCase();
    if (entryRefLower && entryRefLower === refLower) return true;

    const refSlug = normalizeRefSlug(invoice.reference);
    const entryRefSlug = normalizeRefSlug(entry.reference);
    if (refSlug && entryRefSlug) {
      if (entryRefSlug === refSlug) return true;
      // Bold orderId truncates refSlug to 18 chars: only allow prefix matching for >= 16 chars
      // so short references like FAC-1 never collide with FAC-10.
      if (entryRefSlug.length >= 16 && refSlug.startsWith(entryRefSlug)) return true;
    }

    if (refSlug && entry.paymentLinkId) {
      const linkLower = entry.paymentLinkId.toLowerCase();
      if (linkLower.includes(`-${refSlug}-`)) return true;
      if (refSlug.length >= 16 && linkLower.includes(`-${refSlug.slice(0, 18)}-`)) return true;
    }
    return false;
  };

  const findLatestMatching = (
    invoice: PaymentRecord,
    list: BoldWebhookRecord[],
    windowMs: number | null
  ): BoldWebhookRecord | undefined => {
    let best: BoldWebhookRecord | undefined;
    let bestTs = -1;
    for (const entry of list) {
      if (windowMs !== null && !isWithinWindow(entry.transactionDate, windowMs, nowMs)) continue;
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
    const approvedMatch = findLatestMatching(invoice, boldApprovedList, null);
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

    const activeOrderId = (activeOrderIdByInvoice[invoice.id] || '').trim();
    const localStartedTs = activeWaitingIds[invoice.id] || 0;
    const dismissedAt = dismissedPendingByInvoice[invoice.id] || 0;

    // Exact active orderId denial check first (immune to browser/server clock skew)
    const exactActiveDenied = activeOrderId
      ? boldCancelledList.find((e) => e.paymentLinkId && e.paymentLinkId === activeOrderId)
      : undefined;
    if (exactActiveDenied) {
      return {
        effectiveIsPaid: false,
        isWaitingWebhook: false,
        isDeniedByWebhook: true,
        approvedMatch: undefined as BoldWebhookRecord | undefined,
        deniedMatch: exactActiveDenied,
      };
    }

    // Use shorter auto-wait window (20 min) for uninitiated DB PENDING rows so abandoned sessions
    // from hours earlier don't lock out the PAGAR button, while active sessions wait normally.
    const pendingWindow = localStartedTs > 0 ? BOLD_PENDING_WINDOW_MS : BOLD_AUTO_WAIT_WINDOW_MS;
    const pendingMatch = findLatestMatching(invoice, boldInProcessList, pendingWindow);
    const deniedMatch = findLatestMatching(invoice, boldCancelledList, BOLD_PENDING_WINDOW_MS);
    const pendingTs = pendingMatch ? parseTimestampMs(pendingMatch.transactionDate) : 0;
    const deniedTs = deniedMatch ? parseTimestampMs(deniedMatch.transactionDate) : 0;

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

  const handleBoldCheckoutStarted = (invoice: PaymentRecord, orderId?: string) => {
    const startedAt = Date.now();
    setActiveWaitingIds((prev) => ({ ...prev, [invoice.id]: startedAt }));
    if (orderId && orderId.trim()) {
      setActiveOrderIdByInvoice((prev) => ({ ...prev, [invoice.id]: orderId.trim() }));
    }
    setDismissedPendingByInvoice((prev) => {
      if (!(invoice.id in prev)) return prev;
      const next = { ...prev };
      delete next[invoice.id];
      saveDismissedPendingMap(next);
      return next;
    });
    setBoldReturnNotice({
      tone: 'info',
      text: `Pasarela Bold abierta para la factura Ref. ${invoice.reference}. Al completar el pago, Bold enviará la señal webhook para aceptarlo o negarlo automáticamente.`,
    });
  };

  const runLookup = async (
    cleanCedula: string,
    autoExpandRef?: string
  ): Promise<PaymentRecord[]> => {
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
          getPublicPaymentsByCedulaFromFirestore(cleanCedula),
          fetchPublicBoldWebhookStatus(cleanCedula),
          isSupabaseConfigured
            ? getPublicBoldStatusByCedulaFromSupabase(cleanCedula).catch(() => emptyBoldStatus)
            : Promise.resolve(emptyBoldStatus),
          getBillingSettingsFromFirestore().catch(() => ({ ...DEFAULT_BILLING_SETTINGS })),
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
            (targetSlug && normalizeRefSlug(item.reference) === targetSlug) ||
            (targetSlug.length >= 16 && normalizeRefSlug(item.reference).startsWith(targetSlug))
        );
        if (match) {
          setSelectedInvoiceId(match.id);
        } else if (syncedPayments.length > 0) {
          setSelectedInvoiceId(syncedPayments[0].id);
        }
      } else {
        setSelectedInvoiceId(null);
      }
      return syncedPayments;
    } catch {
      setErrorMsg('No se pudieron consultar tus facturas en este momento. Intenta de nuevo.');
      return [];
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
        // Prioritize the exact orderId opened in this browser session over older DB PENDING rows
        if (ticks % 2 === 1) {
          const pendingOrderIds = Array.from(
            new Set(
              waitingInvoices
                .map(
                  (inv) =>
                    activeOrderIdByInvoice[inv.id] ||
                    findLatestMatching(inv, boldInProcessList, BOLD_PENDING_WINDOW_MS)
                      ?.paymentLinkId
                )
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

          const currentOrderId = (activeOrderIdByInvoice[inv.id] || '').trim();
          const exactDenied = currentOrderId
            ? nextCancelled.find((e) => e.paymentLinkId && e.paymentLinkId === currentOrderId)
            : undefined;
          const latestPending = findLatestMatching(inv, nextInProcess, BOLD_PENDING_WINDOW_MS);
          const latestDenied =
            exactDenied || findLatestMatching(inv, nextCancelled, BOLD_PENDING_WINDOW_MS);
          const pendingTs = latestPending ? parseTimestampMs(latestPending.transactionDate) : 0;
          const localStartedTs = activeWaitingIds[inv.id] || 0;
          const effectivePendingTs = Math.max(pendingTs, localStartedTs);
          const deniedTs = latestDenied ? parseTimestampMs(latestDenied.transactionDate) : 0;

          if (exactDenied || (latestDenied && deniedTs > effectivePendingTs)) {
            newlyDeniedIds.add(inv.id);
            const isExpired = String(latestDenied?.status || '').toUpperCase() === 'EXPIRED';
            setBoldReturnNotice({
              tone: 'err',
              text: isExpired
                ? `La sesión de pago en Bold expiró para la factura Ref. ${inv.reference}. La factura sigue pendiente y puedes intentarlo nuevamente.`
                : `Pago negado por Bold para la factura Ref. ${inv.reference}. La factura sigue pendiente y puedes intentarlo nuevamente.`,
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
          setActiveOrderIdByInvoice((prev) => {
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
  }, [
    searchedCedula,
    loading,
    hasAnyWaitingInvoice,
    results,
    boldInProcessList,
    activeWaitingIds,
    activeOrderIdByInvoice,
  ]);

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
    const rawTxStatus = (params.get('bold-tx-status') || '').trim().toLowerCase();
    const hasBoldReturn =
      params.get('bold_return') === '1' || Boolean(rawTxStatus) || Boolean(boldOrderId);
    if (!hasBoldReturn) return;

    const parsedOrder = /^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$/i.exec(boldOrderId);
    const initialCedula = (params.get('cedula') || parsedOrder?.[1] || '').replace(/\D/g, '');
    const initialRef = (params.get('ref') || parsedOrder?.[2] || '').trim();

    clearVirtualSearchParams();
    updateVirtualHash('consulta-pagos');

    if (CEDULA_REGEX.test(initialCedula)) {
      setCedulaInput(initialCedula);
    }
    setBoldReturnNotice({
      tone: 'info',
      text: 'Regresaste de Bold. Verificando el estado de confirmación para tu factura...',
    });

    void (async () => {
      const verified = boldOrderId ? await verifyBoldTransactionStatus(boldOrderId) : null;
      const finalCedula = (
        CEDULA_REGEX.test(initialCedula) ? initialCedula : verified?.cedula || ''
      ).replace(/\D/g, '');
      const finalRef = (initialRef || verified?.reference || '').trim();

      let loadedInvoices: PaymentRecord[] = [];
      if (CEDULA_REGEX.test(finalCedula)) {
        setCedulaInput(finalCedula);
        loadedInvoices = await runLookup(finalCedula, finalRef);
      }

      const targetSlug = normalizeRefSlug(finalRef);
      const matchedInv = loadedInvoices.find(
        (item) =>
          (finalRef && item.reference.trim().toLowerCase() === finalRef.toLowerCase()) ||
          (targetSlug && normalizeRefSlug(item.reference) === targetSlug) ||
          (targetSlug.length >= 16 && normalizeRefSlug(item.reference).startsWith(targetSlug))
      );

      if (verified?.status === 'APPROVED' || matchedInv?.isPaid) {
        setBoldReturnNotice({
          tone: 'ok',
          text: matchedInv
            ? `¡Pago aceptado por Bold! La factura Ref. ${matchedInv.reference} ya aparece como pagada.`
            : '¡Pago aceptado por Bold! Tu factura fue confirmada exitosamente.',
        });
      } else if (
        verified?.status === 'REJECTED' ||
        verified?.status === 'VOIDED' ||
        rawTxStatus === 'rejected' ||
        rawTxStatus === 'failed'
      ) {
        setBoldReturnNotice({
          tone: 'err',
          text: matchedInv
            ? `Pago negado por Bold para la factura Ref. ${matchedInv.reference}. La factura sigue pendiente y puedes intentarlo nuevamente.`
            : 'El pago fue negado o cancelado en Bold. Puedes intentarlo nuevamente.',
        });
      } else if (verified?.status === 'EXPIRED' || rawTxStatus === 'expired') {
        setBoldReturnNotice({
          tone: 'err',
          text: matchedInv
            ? `La sesión de pago en Bold expiró para la factura Ref. ${matchedInv.reference}. Puedes intentarlo nuevamente.`
            : 'La sesión de pago en Bold expiró. Puedes intentarlo nuevamente.',
        });
      } else {
        // Still PENDING or awaiting Bold webhook: arm active polling for the matched invoice
        if (matchedInv && !matchedInv.isPaid) {
          setActiveWaitingIds((prev) => ({ ...prev, [matchedInv.id]: Date.now() }));
          if (boldOrderId) {
            setActiveOrderIdByInvoice((prev) => ({ ...prev, [matchedInv.id]: boldOrderId }));
          }
        }
        setBoldReturnNotice({
          tone: 'info',
          text: matchedInv
            ? `Tu pago en Bold para la factura Ref. ${matchedInv.reference} sigue en confirmación bancaria. Se actualizará automáticamente.`
            : 'Tu pago en Bold sigue en confirmación bancaria. Consulta nuevamente con tu cédula en unos segundos.',
        });
      }
    })();
  }, []);

  const handleDownloadInvoice = async (
    invoice: PaymentRecord,
    effectiveIsPaid: boolean,
    extra?: {
      paymentMethod?: string;
      transactionId?: string;
      confirmedAtFormatted?: string;
      taxRegime?: string;
      subtotalDisplay?: string;
      discountDisplay?: string;
      taxLabel?: string;
      taxDisplay?: string;
      secondaryTaxLabel?: string;
      secondaryTaxDisplay?: string;
      lateFeeDisplay?: string;
      boldFeeLabel?: string;
      boldFeeDisplay?: string;
      invoiceFooterNote?: string;
    }
  ) => {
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
        ...extra,
      });
      notifySiteActivity({
        eventType: 'pago',
        title: `Descarga de factura PDF (${invoice.reference})`,
        summary: `Un usuario descargó la factura ${invoice.reference} (${effectiveIsPaid ? 'Pagada' : 'Pendiente'}).`,
        details: [
          { label: 'Cédula / Documento', value: invoice.cedula },
          { label: 'Referencia', value: invoice.reference },
          { label: 'Concepto', value: invoice.concept },
          { label: 'Valor', value: invoice.amount },
          { label: 'Estado', value: effectiveIsPaid ? 'Pagada' : 'Pendiente' },
        ],
        pagePath: '/tramites.html#consulta-pagos',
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
    notifySiteActivity({
      eventType: 'pago',
      title: `Consulta de estado de pagos (Cédula ${cleanCedula})`,
      summary: `Se realizó una consulta de pagos en línea para el documento ${cleanCedula}.`,
      details: [{ label: 'Documento consultado', value: cleanCedula }],
      pagePath: '/tramites.html#consulta-pagos',
    });
  };

  const activeInvoice = selectedInvoiceId
    ? results.find((item) => item.id === selectedInvoiceId) || null
    : null;

  useEffect(() => {
    if (!activeInvoice) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedInvoiceId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeInvoice]);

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
          webhookState.effectiveIsPaid ? webhookState.approvedMatch?.amountDisplay : undefined,
          { discountCop: activeInvoice.discountCop, isOverdue: overdue }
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
    <div className="w-full">
      {/* Clean Unboxed Institutional Header */}
      <div className="pb-4 md:pb-6 border-b border-border-subtle flex items-center gap-3 sm:gap-4">
        <img
          src={logoUrl}
          alt="Fundación ULEP"
          className="h-8 sm:h-12 w-auto object-contain shrink-0"
        />
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-brand-dark">
            Consulta y Pago de Facturas
          </h2>
          <p className="hidden md:block text-sm text-ink-muted mt-0.5 leading-relaxed">
            Consulta tus facturas con tu número de cédula, paga en línea o descarga tu certificado.
          </p>
        </div>
      </div>

      {/* 3 Steps ON TOP (hidden on mobile phones) */}
      <div className="hidden md:block py-6 md:py-7 border-b border-border-subtle">
        <ol className="relative grid grid-cols-3 gap-2 sm:gap-5 md:gap-8">
          <div
            aria-hidden="true"
            className="absolute top-2.5 left-[16%] right-[16%] h-px bg-border-subtle pointer-events-none"
          />

          {[
            {
              number: '1',
              icon: Search,
              title: 'Ingresa tu cédula',
            },
            {
              number: '2',
              icon: CreditCard,
              title: 'Elige y paga tu factura',
            },
            {
              number: '3',
              icon: Download,
              title: 'Descarga tu certificado',
            },
          ].map((step) => {
            const StepIcon = step.icon;
            return (
              <li
                key={step.number}
                className="relative flex flex-col items-center md:items-start text-center md:text-left gap-1.5 md:gap-2 min-w-0"
              >
                <div className="relative z-10 flex items-center gap-2 shrink-0 bg-surface px-1.5 md:px-0 md:pr-2.5">
                  <StepIcon className="w-5 h-5 text-brand shrink-0" />
                  <span className="text-[11px] md:text-xs font-extrabold text-brand tabular-nums leading-none">
                    Paso {step.number}
                  </span>
                </div>
                <h4 className="text-[11px] sm:text-xs md:text-[15px] font-bold text-brand-dark leading-tight">
                  {step.title}
                </h4>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Cédula Lookup Bar BELOW the Steps */}
      <form
        onSubmit={handleLookup}
        className="py-6 sm:py-7 border-b border-border-subtle space-y-3"
        noValidate
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="consulta-cedula"
            className="text-sm font-bold text-brand-dark"
          >
            Número de cédula
          </label>
          <span className="text-xs text-ink-muted">
            Solo números, sin puntos ni espacios
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-ink-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            />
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
              className="w-full min-h-[52px] pl-11 pr-10 py-3 rounded-lg bg-surface border border-border-subtle text-base font-medium text-ink placeholder:text-ink-muted/65 tabular-nums transition-all duration-150 focus:outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
            {cedulaInput && (
              <button
                type="button"
                onClick={() => {
                  setCedulaInput('');
                  setErrorMsg('');
                }}
                aria-label="Limpiar número de cédula"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-ink-muted hover:text-brand-dark hover:bg-surface-secondary flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full sm:w-auto min-h-[52px] px-7 py-3 text-sm sm:text-base shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 text-on-brand animate-spin shrink-0" />
            ) : (
              <Search className="w-4 h-4 text-accent shrink-0" />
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
          className={`mt-5 px-4 py-3.5 rounded-lg border text-xs sm:text-sm flex items-start gap-2.5 ${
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

      {/* Lookup Results */}
      {searchedCedula && !loading && !errorMsg && (
        <div className="pt-6">
          {results.length > 0 ? (
            <div>
              <div className="flex flex-col gap-3">
                  {results.map((item) => {
                    const isSelected = selectedInvoiceId === item.id;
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
                        : undefined,
                      { discountCop: item.discountCop, isOverdue: rowOverdue }
                    );

                    const statusDotClass = rowWebhook.effectiveIsPaid
                      ? 'bg-emerald-500'
                      : rowWebhook.isWaitingWebhook
                        ? 'bg-sky-500'
                        : rowWebhook.isDeniedByWebhook || rowOverdue
                          ? 'bg-red-500'
                          : 'bg-amber-500';

                    const statusTextClass = rowWebhook.effectiveIsPaid
                      ? 'text-emerald-700'
                      : rowWebhook.isWaitingWebhook
                        ? 'text-sky-700'
                        : rowWebhook.isDeniedByWebhook || rowOverdue
                          ? 'text-red-700'
                          : 'text-amber-700';

                    const statusLabel = rowWebhook.effectiveIsPaid
                      ? 'Pagada'
                      : rowWebhook.isWaitingWebhook
                        ? 'En confirmación'
                        : rowWebhook.isDeniedByWebhook
                          ? 'Pago negado'
                          : rowOverdue
                            ? 'En mora'
                            : 'Por pagar';

                    const cardBorderClass = rowWebhook.effectiveIsPaid
                      ? 'border-emerald-200 hover:border-emerald-300'
                      : rowWebhook.isWaitingWebhook
                        ? 'border-sky-200 hover:border-sky-300'
                        : rowWebhook.isDeniedByWebhook || rowOverdue
                          ? 'border-red-200 hover:border-red-300'
                          : 'border-slate-200 hover:border-brand/45';

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedInvoiceId(item.id)}
                        aria-pressed={isSelected}
                        className={`group relative w-full text-left rounded-2xl border bg-surface px-5 py-4 sm:px-6 sm:py-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.08)] hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.14)] transition-all duration-150 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${cardBorderClass} ${
                          isSelected ? 'border-brand ring-2 ring-brand/15' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-bold ${statusTextClass}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusDotClass}`}
                              />
                              {statusLabel}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-ink-muted tabular-nums">
                              Ref. {item.reference}
                            </span>
                          </div>

                          <p className="text-[15px] sm:text-base font-extrabold text-brand-dark leading-snug">
                            {item.concept || `Factura N.º ${item.reference}`}
                          </p>
                        </div>

                        <div className="pt-3 sm:pt-0 border-t sm:border-t-0 border-border-subtle/70 flex items-center justify-between sm:justify-end gap-5 shrink-0">
                          <div className="sm:text-right">
                            <p className="text-[11px] font-medium text-ink-muted">
                              {rowWebhook.effectiveIsPaid ? 'Pagado' : 'Total'}
                            </p>
                            <p className="text-lg sm:text-xl font-extrabold text-brand-dark tracking-tight tabular-nums whitespace-nowrap">
                              {rowBreakdown.totalDisplay}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-brand group-hover:translate-x-0.5 transition-transform whitespace-nowrap shrink-0">
                            <span>
                              {rowWebhook.effectiveIsPaid ? 'Certificado' : 'Ver factura'}
                            </span>
                            <ChevronRight className="w-4 h-4 shrink-0" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm sm:text-base font-bold text-brand-dark">
                No se encontraron facturas registradas para la cédula {searchedCedula}.
              </p>
              <p className="text-xs sm:text-sm text-ink-muted max-w-lg mx-auto leading-relaxed">
                Si consideras que debes tener un registro activo, comunícate al teléfono{' '}
                {phoneMain} o al correo {emailAdmin}.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Reflected Invoice Screen Modal — Soft Paper Invoice (Minimal On-Screen View) */}
      {activeDetails &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="factura-modal-title"
            onClick={() => setSelectedInvoiceId(null)}
            className="fixed inset-0 z-[9990] bg-black/55 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-xl border border-slate-200 bg-surface overflow-hidden my-auto"
            >
              {/* Soft Top Accent Line */}
              <div className="h-1 bg-brand-dark" />

              {/* Clean Invoice Header */}
              <div className="px-6 py-5 border-b border-slate-200/80 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={logoUrl}
                    alt="Fundación ULEP"
                    className="h-8 sm:h-9 w-auto object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <p
                      id="factura-modal-title"
                      className="text-sm font-extrabold text-brand-dark tracking-tight leading-tight"
                    >
                      Fundación ULEP
                    </p>
                    <p className="text-xs font-mono text-ink-muted tabular-nums mt-0.5">
                      Recibo N.º {activeDetails.invoice.reference}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-bold ${
                      activeDetails.effectiveIsPaid
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : activeDetails.isWaitingWebhook
                          ? 'border-sky-200 bg-sky-50 text-sky-700'
                          : activeDetails.isDeniedByWebhook || activeDetails.overdue
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700'
                    }`}
                  >
                    {activeDetails.effectiveIsPaid
                      ? 'Pagado'
                      : activeDetails.isWaitingWebhook
                        ? 'En confirmación'
                        : activeDetails.isDeniedByWebhook
                          ? 'Pago negado'
                          : activeDetails.overdue
                            ? 'En mora'
                            : 'Pendiente'}
                  </span>

                  <button
                    type="button"
                    onClick={() => setSelectedInvoiceId(null)}
                    aria-label="Cerrar factura"
                    className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-surface-secondary text-ink-muted hover:text-brand-dark flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Essential Invoice Body */}
              <div className="px-6 py-5 space-y-5">
                {/* Concise 2-Item Holder & Due Date Row */}
                <div className="grid grid-cols-2 gap-4 text-xs pb-4 border-b border-slate-200/80">
                  <div className="min-w-0">
                    <p className="text-ink-muted">Titular</p>
                    {activeDetails.invoice.holderName ? (
                      <>
                        <p className="font-bold text-brand-dark mt-0.5 truncate">
                          {activeDetails.invoice.holderName}
                        </p>
                        <p className="text-[11px] font-medium text-ink-muted tabular-nums">
                          {formatDocumentTypeLabel(activeDetails.invoice.documentType)}{' '}
                          {activeDetails.invoice.cedula}
                        </p>
                      </>
                    ) : (
                      <p className="font-bold text-brand-dark tabular-nums mt-0.5">
                        {formatDocumentTypeLabel(activeDetails.invoice.documentType)}{' '}
                        {activeDetails.invoice.cedula}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-ink-muted">Fecha límite</p>
                    <p className="font-semibold text-ink mt-0.5">
                      {activeDetails.invoice.hasDueDate && activeDetails.invoice.dueDate
                        ? formatSpanishDate(activeDetails.invoice.dueDate)
                        : 'Sin fecha límite'}
                    </p>
                  </div>
                </div>

                {/* Concept & Total Box */}
                <div className="rounded-lg border border-slate-200/90 overflow-hidden">
                  <div className="px-4 py-3.5 bg-surface flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-ink-muted">Concepto</p>
                      <p className="text-sm sm:text-[15px] font-bold text-brand-dark leading-snug mt-0.5">
                        {activeDetails.invoice.concept ||
                          `Factura N.º ${activeDetails.invoice.reference}`}
                      </p>
                      {(activeDetails.invoice.category || activeDetails.invoice.billingPeriod) && (
                        <p className="text-[11px] text-ink-muted mt-1">
                          {[activeDetails.invoice.category, activeDetails.invoice.billingPeriod]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-4 py-3.5 bg-surface-secondary/70 border-t border-slate-200/80 flex items-baseline justify-between gap-3">
                    <span className="text-xs font-bold text-ink-muted">
                      {activeDetails.effectiveIsPaid ? 'Total pagado' : 'Total a pagar'}
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-extrabold text-brand-dark tracking-tight tabular-nums">
                        {activeDetails.breakdown.totalDisplay}
                      </span>
                      <span className="text-xs font-bold text-ink-muted">COP</span>
                    </div>
                  </div>
                </div>

                {/* Dashed Paper Tear Line + Pay or Download Certificate Action */}
                <div className="pt-4 border-t border-dashed border-slate-200 space-y-3">
                  {activeDetails.effectiveIsPaid ? (
                    <button
                      type="button"
                      onClick={() => {
                        const showBreakdown = billingSettings.showBreakdownOnPdf !== false;
                        const bd = activeDetails.breakdown;
                        void handleDownloadInvoice(activeDetails.effectiveInvoice, true, {
                          paymentMethod:
                            activeDetails.approvedMatch?.paymentMethod ||
                            activeDetails.invoice.paymentMethodManual ||
                            undefined,
                          transactionId: activeDetails.approvedMatch?.paymentLinkId,
                          confirmedAtFormatted: formatReceiptDateTime(
                            activeDetails.approvedMatch?.transactionDate ||
                              activeDetails.invoice.updatedAt ||
                              activeDetails.invoice.createdAt
                          ),
                          taxRegime: billingSettings.taxRegime || undefined,
                          invoiceFooterNote: billingSettings.invoiceFooterNote || undefined,
                          ...(showBreakdown && bd.hasChargesApplied
                            ? {
                                subtotalDisplay: bd.baseDisplay,
                                discountDisplay:
                                  bd.discountCop > 0 ? bd.discountDisplay : undefined,
                                taxLabel: billingSettings.taxLabel || undefined,
                                taxDisplay: bd.taxCop > 0 ? bd.taxDisplay : undefined,
                                secondaryTaxLabel: billingSettings.secondaryTaxLabel || undefined,
                                secondaryTaxDisplay:
                                  bd.secondaryTaxCop > 0 ? bd.secondaryTaxDisplay : undefined,
                                lateFeeDisplay: bd.lateFeeCop > 0 ? bd.lateFeeDisplay : undefined,
                                boldFeeLabel: billingSettings.boldFeeLabel || undefined,
                                boldFeeDisplay:
                                  bd.boldFeeChargedToPayerCop > 0
                                    ? bd.boldFeeChargedToPayerDisplay
                                    : undefined,
                              }
                            : {}),
                        });
                      }}
                      disabled={activeDetails.isDownloading}
                      className="btn-success w-full min-h-[52px] px-7 py-3 text-sm sm:text-base"
                    >
                      {activeDetails.isDownloading ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Download className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {activeDetails.isDownloading
                          ? 'Generando certificado...'
                          : 'Descargar certificado'}
                      </span>
                    </button>
                  ) : activeDetails.isWaitingWebhook ? (
                    <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 space-y-2 text-xs text-sky-900">
                      <p className="font-bold text-sky-900 flex items-center gap-2 text-sm">
                        <Loader2 className="w-4 h-4 text-sky-700 animate-spin shrink-0" />
                        <span>Confirmando pago con Bold...</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedPendingByInvoice((prev) => {
                            const next = {
                              ...prev,
                              [activeDetails.invoice.id]: Date.now(),
                            };
                            saveDismissedPendingMap(next);
                            return next;
                          });
                          setActiveWaitingIds((prev) => {
                            const next = { ...prev };
                            delete next[activeDetails.invoice.id];
                            return next;
                          });
                          setActiveOrderIdByInvoice((prev) => {
                            const next = { ...prev };
                            delete next[activeDetails.invoice.id];
                            return next;
                          });
                          setBoldReturnNotice(null);
                        }}
                        className="inline-block text-xs font-semibold text-sky-800 hover:text-sky-950 underline underline-offset-2 cursor-pointer"
                      >
                        ¿Cerraste Bold sin pagar? Volver a intentar
                      </button>
                    </div>
                  ) : (
                    <>
                      {activeDetails.isDeniedByWebhook && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                          <span>
                            {String(activeDetails.deniedMatch?.status || '').toUpperCase() ===
                            'EXPIRED'
                              ? 'La sesión de pago en Bold expiró. Puedes intentar nuevamente.'
                              : 'Pago negado por Bold. Puedes intentar nuevamente.'}
                          </span>
                        </div>
                      )}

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
                    </>
                  )}

                  {activeDetails.payError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                      <span>{activeDetails.payError}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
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
      notifySiteActivity({
        eventType: 'paz_y_salvo',
        title: `Consulta de Paz y Salvo (Cédula ${cleanCedula})`,
        summary: `Se consultaron certificados de Paz y Salvo para el documento ${cleanCedula} (${results.length} encontrado${results.length === 1 ? '' : 's'}).`,
        details: [
          { label: 'Documento consultado', value: cleanCedula },
          { label: 'Certificados encontrados', value: String(results.length) },
        ],
        pagePath: '/tramites.html#paz-y-salvo',
      });
    } catch {
      setErrorMsg('No se pudo consultar tu Paz y Salvo en este momento. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      {/* Clean Unboxed Institutional Header */}
      <div className="pb-6 border-b border-border-subtle flex items-center gap-3.5">
        <FileCheck2 className="w-7 h-7 text-brand shrink-0" />
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-brand-dark tracking-tight">
            Certificados de Paz y Salvo
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-0.5 leading-relaxed">
            Ingresa tu número de cédula para consultar y descargar tus certificados vigentes.
          </p>
        </div>
      </div>

      {/* 3 Steps ON TOP (hidden on mobile phones) */}
      <div className="hidden md:block py-6 md:py-7 border-b border-border-subtle">
        <ol className="relative grid grid-cols-1 md:grid-cols-3 gap-5 md:gap-8">
          <div
            aria-hidden="true"
            className="hidden md:block absolute top-2.5 left-[16%] right-[16%] h-px bg-border-subtle pointer-events-none"
          />
          {[
            {
              number: '1',
              icon: Search,
              title: 'Digita tu cédula',
            },
            {
              number: '2',
              icon: FileCheck2,
              title: 'Verifica el registro',
            },
            {
              number: '3',
              icon: Download,
              title: 'Descarga tu certificado',
            },
          ].map((step) => {
            const StepIcon = step.icon;
            return (
              <li
                key={step.number}
                className="relative flex md:flex-col items-center md:items-start gap-3 md:gap-2"
              >
                <div className="relative z-10 flex items-center gap-2 shrink-0 bg-surface pr-2.5">
                  <StepIcon className="w-5 h-5 text-brand shrink-0" />
                  <span className="text-xs font-extrabold text-brand tabular-nums">
                    Paso {step.number}
                  </span>
                </div>
                <h4 className="text-sm sm:text-[15px] font-bold text-brand-dark">
                  {step.title}
                </h4>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Cédula Lookup Bar BELOW the Steps */}
      <form
        onSubmit={handleLookup}
        className="py-6 sm:py-7 border-b border-border-subtle space-y-3"
        noValidate
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="consulta-paz-cedula"
            className="text-sm font-bold text-brand-dark"
          >
            Número de cédula
          </label>
          <span className="text-xs text-ink-muted">Solo números, sin puntos ni espacios</span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-ink-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              id="consulta-paz-cedula"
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
              className="w-full min-h-[52px] pl-11 pr-10 py-3 rounded-lg bg-surface border border-border-subtle text-base font-medium text-ink placeholder:text-ink-muted/65 tabular-nums transition-all duration-150 focus:outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
            {cedulaInput && (
              <button
                type="button"
                onClick={() => {
                  setCedulaInput('');
                  setErrorMsg('');
                }}
                aria-label="Limpiar número de cédula"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-ink-muted hover:text-brand-dark hover:bg-surface-secondary flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full sm:w-auto min-h-[52px] px-7 py-3 text-sm sm:text-base shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 text-on-brand animate-spin shrink-0" />
            ) : (
              <Search className="w-4 h-4 text-accent shrink-0" />
            )}
            <span>{loading ? 'Consultando...' : 'Consultar Paz y Salvo'}</span>
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs sm:text-sm font-medium text-red-700 flex items-center gap-1.5 pt-1">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}
      </form>

      {/* Results */}
      {searchedCedula && !loading && !errorMsg && (
        <div className="pt-6">
          {items.length > 0 ? (
            <>
              <div className="divide-y divide-border-subtle border-t border-b border-border-subtle">
                {items.map((item) => {
                  const isExpanded = expandedId === item.id;
                  const safeHref = sanitizeExternalUrl(item.downloadUrl);
                  return (
                    <div key={item.id} className="transition-colors">
                      <div className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-semibold text-brand tabular-nums">
                            Registro N.º {item.registrationNumber}
                          </p>
                          <h3 className="text-base font-bold text-brand-dark">{item.name}</h3>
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
                            className="btn-primary min-h-[44px] px-6 py-2.5 text-xs sm:text-sm shrink-0"
                          >
                            <Download className="w-4 h-4 text-accent" />
                            <span>Descargar Paz y Salvo</span>
                          </a>
                        )}
                      </div>

                      {item.description && isExpanded && (
                        <div className="pb-5 pt-3 border-t border-border-subtle/70 text-xs sm:text-sm text-ink-muted leading-relaxed">
                          {item.description}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm sm:text-base font-bold text-brand-dark">
                No se encontraron certificados de Paz y Salvo para la cédula {searchedCedula}.
              </p>
              <p className="text-xs sm:text-sm text-ink-muted max-w-lg mx-auto leading-relaxed">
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
  const [activePanel, setActivePanel] = useState<TramitesPanelId | null>(() => {
    const currentRoute = getCurrentVirtualRoute();
    const initialHash = (currentRoute.hash || window.location.hash).replace(
      /^#/,
      ''
    ) as TramitesPanelId;
    if (VALID_PANELS.has(initialHash)) return initialHash;

    const params = new URLSearchParams(currentRoute.search || window.location.search);
    const boldOrderId = (params.get('bold-order-id') || '').trim().toUpperCase();
    if (params.get('bold_donation') === '1' || boldOrderId.startsWith('DON-ULEP-')) {
      return 'donaciones';
    }
    if (params.get('bold_return') === '1' || params.get('bold-tx-status') || boldOrderId) {
      return 'consulta-pagos';
    }
    return null;
  });
  const [adminOpen, setAdminOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('ulep_tramites_admin_open_v1') === '1';
    } catch {
      return false;
    }
  });
  const [donationReturnNotice, setDonationReturnNotice] = useState<DonationReturnStatus | null>(
    null
  );
  const panelContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (adminOpen) {
        window.sessionStorage.setItem('ulep_tramites_admin_open_v1', '1');
      } else {
        window.sessionStorage.removeItem('ulep_tramites_admin_open_v1');
      }
    } catch {
      // Ignore storage errors
    }
  }, [adminOpen]);

  useEffect(() => {
    const syncPanel = (rawHash: string) => {
      const clean = rawHash.replace(/^#/, '') as TramitesPanelId;
      if (VALID_PANELS.has(clean)) {
        setActivePanel(clean);
      } else if (!clean) {
        setActivePanel(null);
      }
    };

    const currentRoute = getCurrentVirtualRoute();
    const params = new URLSearchParams(currentRoute.search || window.location.search);
    const rawOrderId = (params.get('bold-order-id') || '').trim();
    const boldOrderId = rawOrderId.toUpperCase();
    const isDonationReturn =
      params.get('bold_donation') === '1' || boldOrderId.startsWith('DON-ULEP-');
    const isPaymentReturn =
      !isDonationReturn &&
      (params.get('bold_return') === '1' ||
        Boolean(params.get('bold-tx-status')) ||
        Boolean(boldOrderId));

    if (isDonationReturn) {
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
          text: 'Tu donación está pendiente de confirmación bancaria en Bold. ¡Muchas gracias por apoyar a la Fundación ULEP!',
        });
      } else {
        setDonationReturnNotice({
          tone: 'ok',
          text: 'Gracias por utilizar el botón de donaciones Bold de la Fundación ULEP.',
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
    } else if (isPaymentReturn) {
      setActivePanel('consulta-pagos');
    } else {
      syncPanel(currentRoute.hash || window.location.hash);
    }

    const unsubscribeRoute = subscribeVirtualRoute((nextRoute) => {
      if (nextRoute.page === 'tramites') {
        syncPanel(nextRoute.hash || '');
      }
    });

    const handleNativeHashChange = () => syncPanel(window.location.hash);
    window.addEventListener('hashchange', handleNativeHashChange);
    return () => {
      unsubscribeRoute();
      window.removeEventListener('hashchange', handleNativeHashChange);
    };
  }, []);

  const handleOpenPanel = (panelId: TramitesPanelId) => {
    setActivePanel(panelId);
    updateVirtualHash(panelId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBackToHub = () => {
    setActivePanel(null);
    updateVirtualHash('');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const serviceTabs: {
    id: TramitesPanelId;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'consulta-pagos',
      label: 'Pagos',
      subtitle: 'Consulta y pago de facturas',
      icon: ReceiptText,
    },
    {
      id: 'paz-y-salvo',
      label: 'Paz y Salvo',
      subtitle: 'Descarga de certificados',
      icon: FileCheck2,
    },
    {
      id: 'donaciones',
      label: 'Donaciones',
      subtitle: 'Aportes en línea y QR',
      icon: HeartHandshake,
    },
    {
      id: 'pqrs',
      label: 'PQRS',
      subtitle: 'Radicación de solicitudes',
      icon: FileText,
    },
    {
      id: 'preguntas-frecuentes',
      label: 'Preguntas Frecuentes',
      subtitle: 'Dudas y respuestas rápidas',
      icon: HelpCircle,
    },
  ];

  // Standalone full-screen view (NO site header, NO site footer, unboxed flat canvas)
  if (activePanel) {
    return (
      <div className="min-h-screen w-full bg-surface flex flex-col">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-12 sm:pb-16 flex-1">
          <div className="mb-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBackToHub}
              className="btn-secondary min-h-[40px] px-4 py-2 text-xs sm:text-sm"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Volver a Trámites</span>
            </button>
          </div>

          <div ref={panelContainerRef} className="w-full">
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
              <div className="w-full">
                <div className="pb-6 border-b border-border-subtle flex items-center gap-3.5">
                  <HeartHandshake className="w-7 h-7 text-brand shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-brand-dark tracking-tight">
                      Donaciones y Apoyo Social
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5 leading-relaxed">
                      Apoya nuestros programas de formación donando en línea el valor que desees o escaneando nuestro código QR.
                    </p>
                  </div>
                </div>

                <div className="pt-7 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
                  {/* Bold Custom-Amount Donation Plugin */}
                  <div className="lg:col-span-7">
                    <BoldDonationWidget
                      returnNotice={donationReturnNotice}
                      onDismissReturnNotice={() => setDonationReturnNotice(null)}
                    />
                  </div>

                  {/* QR Code & Donation Certificates Column */}
                  <div className="lg:col-span-5 lg:pl-8 lg:border-l lg:border-border-subtle space-y-6">
                    <div className="flex flex-col items-center gap-4 text-center py-1">
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-brand-dark">
                          O escanea con QR Bre-B
                        </h3>
                        <p className="text-xs text-ink-muted">
                          Desde la app de tu banco o billetera digital
                        </p>
                      </div>

                      <div className="w-full max-w-[170px] sm:max-w-[230px] rounded-xl border border-border-subtle bg-white p-2 overflow-hidden">
                        <img
                          src={withBase('/assets/aistudio/IMG_1797019804416_3f542513.png')}
                          alt="Código QR Bold Bre-B para donaciones a la Fundación ULEP (@bold902050377)"
                          className="w-full h-auto rounded-lg object-contain block"
                        />
                      </div>

                      <a
                        href={withBase('/assets/aistudio/IMG_1797019804416_3f542513.png')}
                        download="QR_Donaciones_Fundacion_ULEP.png"
                        className="btn-secondary min-h-[40px] px-5 py-2 text-xs"
                      >
                        <Download className="w-3.5 h-3.5 text-brand" />
                        <span>Descargar QR</span>
                      </a>
                    </div>

                    <div className="pt-5 border-t border-border-subtle flex items-start gap-3 text-left">
                      <Mail className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-brand-dark">
                          Certificados de donación
                        </p>
                        <a
                          href={`mailto:${org.emailAdmin}`}
                          className="mt-0.5 block text-xs sm:text-sm text-brand hover:text-brand-hover hover:underline break-all"
                        >
                          {org.emailAdmin}
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activePanel === 'pqrs' && (
              <div className="w-full">
                <PqrsInlinePanel />
              </div>
            )}

            {activePanel === 'preguntas-frecuentes' && (
              <div className="w-full">
                <div className="pb-6 border-b border-border-subtle flex items-center gap-3.5">
                  <HelpCircle className="w-7 h-7 text-brand shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-brand-dark tracking-tight">
                      Preguntas Frecuentes
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5 leading-relaxed">
                      Respuestas claras sobre pagos, certificados, cursos y canales de atención.
                    </p>
                  </div>
                </div>
                <div className="pt-6">
                  <FaqAccordionContent />
                </div>
              </div>
            )}
          </div>
        </div>

        <ErrorBoundary>
          <AdminPortalOverlay
            isOpen={adminOpen}
            onClose={() => setAdminOpen(false)}
          />
        </ErrorBoundary>
      </div>
    );
  }

  // Trámites Hub with the 5 Services as Prominent Buttons
  return (
    <SiteLayout>
      <main className="relative overflow-hidden w-full flex-1 bg-surface-secondary">
        <img
          src={withBase(media.patternBg)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none hidden sm:block absolute left-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain opacity-[0.06] mix-blend-multiply"
        />
        <img
          src={withBase(media.patternBg)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.06] mix-blend-multiply"
        />

        <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          {/* Clean Editorial Page Header */}
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
            <h1 className="text-2xl sm:text-4xl font-extrabold text-brand-dark tracking-tight text-balance">
              Trámites <span className="text-brand">y</span> Servicios en Línea
            </h1>
            <p className="text-sm sm:text-base text-ink-muted mt-2.5 leading-relaxed">
              Selecciona el trámite que deseas realizar.{' '}
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="text-xs font-semibold text-brand hover:text-brand-hover hover:underline underline-offset-2 transition-colors cursor-pointer bg-transparent border-0 p-0 align-baseline"
              >
                login
              </button>
            </p>
          </div>

          {/* 5 Service Action Buttons */}
          <div
            aria-label="Servicios en línea"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5"
          >
            {serviceTabs.map(({ id, label, subtitle, icon: Icon }) => (
              <button
                key={id}
                id={id}
                type="button"
                onClick={() => handleOpenPanel(id)}
                className="group w-full text-left rounded-xl border border-slate-200 bg-surface hover:border-brand/60 hover:bg-sky-50/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] px-5 py-4 transition-all duration-200 ease-out cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Icon className="w-5 h-5 sm:w-6 sm:h-6 text-brand group-hover:text-brand-dark shrink-0 transition-colors duration-200" />
                  <div className="min-w-0">
                    <span className="block text-[15px] sm:text-base font-extrabold text-brand-dark group-hover:text-brand transition-colors truncate">
                      {label}
                    </span>
                    <span className="block text-xs text-ink-muted mt-0.5 truncate">
                      {subtitle}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-ink-muted group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            ))}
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
