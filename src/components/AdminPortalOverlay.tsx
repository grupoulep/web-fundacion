import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReceiptText,
  FileCheck2,
  ClipboardList,
  MessageSquareWarning,
  Building2,
  LogOut,
  X,
  AlertCircle,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { resolveApiUrl } from '../lib/apiUrl';
import {
  getSupabaseClient,
  isSupabaseAdminUser,
  isSupabaseConfigured,
  SUPABASE_ADMIN_EMAIL,
  supabaseProjectUrl,
} from '../lib/supabase';
import {
  createPaymentInSupabase,
  createPazYSalvoInSupabase,
  deletePaymentInSupabase,
  deletePazYSalvoInSupabase,
  listAdminBoldPaymentsFromSupabase,
  markBoldPaymentSyncedInSupabase,
  saveBillingSettingsInSupabase,
  subscribeAdminBoldPaymentsSupabase,
  subscribeAdminPaymentsSupabase,
  subscribeAdminPazYSalvosSupabase,
  subscribeBillingSettingsSupabase,
  togglePaymentPaidInSupabase,
  updatePaymentInSupabase,
  updatePazYSalvoInSupabase,
} from '../security/supabaseTramites';
import {
  deleteEmpresaSubmissionInSupabase,
  deletePqrsSubmissionInSupabase,
  subscribeAdminEmpresaSubmissionsSupabase,
  subscribeAdminPqrsSubmissionsSupabase,
  updatePqrsStatusInSupabase,
} from '../security/supabaseForms';
import {
  appendSupabaseAuditLog,
  fetchSupabaseAuditLogsOnce,
  subscribeSupabaseAuditLogs,
} from '../security/supabaseAudit';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  auth,
  googleProvider,
  isFirebaseAdminUser,
  PRIMARY_ADMIN_EMAIL,
} from '../security/firebase';
import {
  appendFirestoreAuditLog,
  fetchFirestoreAuditLogsOnce,
  subscribeFirestoreAuditLogs,
  type AuditNetworkContext,
  type FirestoreAuditAction,
  type FirestoreAuditLogRecord,
  type FirestoreAuditModule,
} from '../security/firestoreAudit';
import {
  createPaymentInFirestore,
  createPazYSalvoInFirestore,
  deletePaymentInFirestore,
  deletePazYSalvoInFirestore,
  saveBillingSettingsInFirestore,
  subscribeAdminPayments,
  subscribeAdminPazYSalvos,
  subscribeBillingSettings,
  togglePaymentPaidInFirestore,
  updatePaymentInFirestore,
  updatePazYSalvoInFirestore,
  type BillingSettings,
  type PaymentRecord,
  type PazYSalvoRecord,
} from '../security/firestoreTramites';
import {
  calculateInvoiceBreakdown,
  DEFAULT_BILLING_SETTINGS,
  formatCopAmount,
} from '../utils/billingCalc';
import {
  deleteEmpresaSubmissionInFirestore,
  deletePqrsSubmissionInFirestore,
  subscribeAdminEmpresaSubmissions,
  subscribeAdminPqrsSubmissions,
  updatePqrsStatusInFirestore,
  type EmpresaSubmissionRecord,
  type PqrsStatus,
  type PqrsSubmissionRecord,
} from '../security/firestoreForms';
import { sanitizeExternalUrl } from '../security/security';
import AuditLogsTableSection from './AuditLogsTableSection';
import AdminPqrsSection from './AdminPqrsSection';
import AdminEmpresaSection from './AdminEmpresaSection';
import AdminPagosSection, {
  isPaymentOverdue,
  type BoldConfigStatus,
  type BoldPaymentItem,
  type SavePaymentInput,
} from './AdminPagosSection';
import AdminPazYSalvoSection, {
  type SavePazYSalvoInput,
} from './AdminPazYSalvoSection';

export type { PaymentRecord, PazYSalvoRecord };

interface AdminPortalOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged?: () => void;
}

type AdminSection =
  | 'pagos'
  | 'paz-y-salvo'
  | 'pqrs'
  | 'form-empresa'
  | 'auditoria';

const CEDULA_REGEX = /^[0-9]{5,15}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const HTTPS_URL_REGEX = /^https:\/\/.+/;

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

function formatDateTime(isoStr: string): string {
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return isoStr;
  return date.toLocaleString('es-CO', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * RFC-4180 aware CSV parser supporting both comma (,) and semicolon (;) delimiters
 * so spreadsheets exported from Spanish/Colombian Excel parse reliably.
 */
function parseCsvRows(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = clean.split('\n').find((line) => line.trim().length > 0) ?? '';
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolonCount > commaCount ? ';' : ',';

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        matrix.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    matrix.push(row);
  }

  if (matrix.length < 2) return [];
  const headers = matrix[0].map(normalizeHeaderKey);
  const records: Record<string, string>[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      if (header) {
        obj[header] = (cells[idx] ?? '').trim();
      }
    });
    records.push(obj);
  }
  return records;
}

function getTodayDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function downloadCsvTemplate(filename: string, headers: string[], rows: string[][]) {
  const escapeCell = (rawVal: string) => {
    const val = String(rawVal ?? '');
    // Neutralize leading spreadsheet formula characters (=, +, -, @, tab, CR)
    const safeVal = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
    if (/[",\r\n;]/.test(safeVal)) {
      return `"${safeVal.replace(/"/g, '""')}"`;
    }
    return safeVal;
  };
  const lines = [headers.join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getActionMeta(action: string): { label: string; colorClass: string } {
  switch (action) {
    case 'CREAR':
      return { label: 'Registro', colorClass: 'text-emerald-700' };
    case 'EDITAR':
      return { label: 'Edición', colorClass: 'text-brand' };
    case 'CAMBIAR_ESTADO':
      return { label: 'Cambio de estado', colorClass: 'text-amber-700' };
    case 'ELIMINAR':
      return { label: 'Eliminación', colorClass: 'text-red-700' };
    case 'CARGA_MASIVA':
      return { label: 'Carga masiva', colorClass: 'text-brand-dark' };
    case 'EXPORTAR':
      return { label: 'Exportación CSV', colorClass: 'text-teal-700' };
    case 'INICIO_SESION':
      return { label: 'Inicio de sesión', colorClass: 'text-brand-hover' };
    case 'CIERRE_SESION':
      return { label: 'Cierre de sesión', colorClass: 'text-ink-muted' };
    default:
      return { label: action, colorClass: 'text-ink' };
  }
}

function getModuleLabel(moduleName: string): string {
  switch (moduleName) {
    case 'PAGOS':
      return 'Pagos';
    case 'PAZ_Y_SALVO':
      return 'Paz y Salvo';
    case 'PQRS':
      return 'PQRS';
    case 'FORM_EMPRESA':
      return 'Form Empresa';
    case 'ACCESO':
      return 'Acceso';
    case 'AUDITORIA':
      return 'Auditoría';
    default:
      return moduleName;
  }
}

function getFirebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

function formatGoogleAuthError(error: unknown): string {
  const code = getFirebaseErrorCode(error);
  const currentHost =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'este dominio';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `El dominio "${currentHost}" aún no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Dominios autorizados.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Se cerró la ventana de Google antes de completar el acceso.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes e intenta nuevamente.';
    case 'auth/network-request-failed':
      return 'No hubo respuesta de Google. Verifica tu conexión a internet e intenta nuevamente.';
    default:
      return code
        ? `No se pudo completar el inicio de sesión con Google (${code}).`
        : 'No se pudo completar el inicio de sesión con Google.';
  }
}

async function fetchJsonIfAvailable<T>(
  url: string,
  init?: RequestInit
): Promise<T | null> {
  try {
    const res = await fetch(resolveApiUrl(url), init);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export default function AdminPortalOverlay({
  isOpen,
  onClose,
  onDataChanged,
}: AdminPortalOverlayProps) {
  // Server-verified Bearer token held strictly in React memory (never persisted in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Optional precise browser GPS coordinates for audit metadata
  const [geoCoords, setGeoCoords] = useState<string>('');
  const [geoStatus, setGeoStatus] = useState<'idle' | 'requesting' | 'active' | 'denied'>('idle');

  // Active left-sidebar tab & collapsed icon-only rail state
  const [activeSection, setActiveSection] = useState<AdminSection>('pagos');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const handleSelectSection = useCallback((section: AdminSection) => {
    setActiveSection(section);
    setSidebarCollapsed(true);
  }, []);

  // Pagos state
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentImporting, setPaymentImporting] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Bold online gateway payments (PostgreSQL webhook ledger)
  const [boldPayments, setBoldPayments] = useState<BoldPaymentItem[]>([]);
  const [boldConfig, setBoldConfig] = useState<BoldConfigStatus | null>(null);
  const [loadingBoldPayments, setLoadingBoldPayments] = useState(false);
  const [syncingBoldId, setSyncingBoldId] = useState<number | null>(null);
  const [togglingBoldSandbox, setTogglingBoldSandbox] = useState(false);
  const autoSyncedBoldIdsRef = useRef<Set<number>>(new Set());

  // Global billing settings (taxes & Bold fees applied to unpaid invoices only)
  const [billingSettings, setBillingSettings] = useState<BillingSettings>({
    ...DEFAULT_BILLING_SETTINGS,
  });

  // Paz y Salvo state
  const [pazYSalvos, setPazYSalvos] = useState<PazYSalvoRecord[]>([]);
  const [loadingPaz, setLoadingPaz] = useState(false);
  const [pazImporting, setPazImporting] = useState(false);
  const [pazNotice, setPazNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Firebase / Supabase Auth state for admin data access
  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => auth.currentUser);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [supabaseAuthReady, setSupabaseAuthReady] = useState(!isSupabaseConfigured);
  const [connectingFirestoreGoogle, setConnectingFirestoreGoogle] = useState(false);

  // Auditoría state
  const [auditLogs, setAuditLogs] = useState<FirestoreAuditLogRecord[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState('');

  // PQRS state
  const [pqrsSubmissions, setPqrsSubmissions] = useState<PqrsSubmissionRecord[]>([]);
  const [loadingPqrs, setLoadingPqrs] = useState(false);
  const [pqrsError, setPqrsError] = useState('');
  const [updatingPqrsId, setUpdatingPqrsId] = useState<string | null>(null);

  // Form Empresa state
  const [empresaSubmissions, setEmpresaSubmissions] = useState<EmpresaSubmissionRecord[]>([]);
  const [loadingEmpresa, setLoadingEmpresa] = useState(false);
  const [empresaError, setEmpresaError] = useState('');
  const [deletingEmpresaId, setDeletingEmpresaId] = useState<string | null>(null);

  const isFirebaseAdmin = isSupabaseConfigured
    ? isSupabaseAdminUser(supabaseUser)
    : isFirebaseAdminUser(firebaseUser);
  const dataAuthReady = isSupabaseConfigured ? supabaseAuthReady : firebaseAuthReady;

  // Build standardized audit metadata headers for every admin request
  const buildAuditHeaders = useCallback(
    (token?: string | null, includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) headers['X-Audit-Timezone'] = tz;
      } catch {
        // Ignore if Intl API is unavailable
      }
      if (typeof navigator !== 'undefined' && navigator.language) {
        headers['X-Audit-Locale'] = navigator.language;
      }
      if (typeof window !== 'undefined' && window.screen) {
        headers['X-Audit-Screen'] = `${window.screen.width}x${window.screen.height}`;
      }
      if (geoCoords) {
        headers['X-Audit-Geo'] = geoCoords;
      }
      return headers;
    },
    [geoCoords]
  );

  const requestExactLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('denied');
      return;
    }
    setGeoStatus('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(4);
        const lng = pos.coords.longitude.toFixed(4);
        setGeoCoords(`${lat}, ${lng}`);
        setGeoStatus('active');
      },
      () => {
        setGeoStatus('denied');
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
    );
  }, []);

  // Silently read GPS coordinates if permission was already granted by the browser
  useEffect(() => {
    if (!isOpen || geoCoords) return;
    if (typeof navigator === 'undefined' || !navigator.permissions || !navigator.geolocation) {
      return;
    }
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        if (status.state === 'granted') {
          requestExactLocation();
        }
      })
      .catch(() => {
        // Permissions API not supported for geolocation in some browsers
      });
  }, [isOpen, geoCoords, requestExactLocation]);

  // Track Firebase Auth readiness, handle redirect returns, and auto-restore verified admin session
  useEffect(() => {
    let active = true;

    void getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        if (!isFirebaseAdminUser(result.user)) {
          await signOut(auth);
          setAuthError(
            `Debes iniciar sesión con la cuenta administradora autorizada (${PRIMARY_ADMIN_EMAIL}).`
          );
          return;
        }
        const idToken = await result.user.getIdToken();
        if (active) {
          setAuthToken(idToken);
          setAuthError('');
        }
      })
      .catch((err) => {
        if (active) {
          setAuthError(formatGoogleAuthError(err));
        }
      });

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setFirebaseAuthReady(true);
      if (isFirebaseAdminUser(user) && user) {
        void user
          .getIdToken()
          .then((idToken) => {
            if (active) {
              setAuthToken((prev) => prev || idToken);
            }
          })
          .catch(() => {
            // Keep manual login option available if token refresh fails
          });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Track Supabase Auth session when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are configured
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = getSupabaseClient();
    if (!client) return;
    let active = true;

    void client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        const session = data.session;
        setSupabaseUser(session?.user ?? null);
        setSupabaseAuthReady(true);
        if (session && isSupabaseAdminUser(session.user)) {
          setAuthToken((prev) => prev || session.access_token);
        }
      })
      .catch(() => {
        if (active) setSupabaseAuthReady(true);
      });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setSupabaseUser(session?.user ?? null);
      setSupabaseAuthReady(true);
      if (session && isSupabaseAdminUser(session.user)) {
        setAuthToken(session.access_token);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const fetchServerAuditContext = useCallback(
    async (token: string): Promise<Partial<AuditNetworkContext>> => {
      const data = await fetchJsonIfAvailable<Partial<AuditNetworkContext>>(
        '/api/admin/audit-context',
        { headers: buildAuditHeaders(token) }
      );
      return data ?? {};
    },
    [buildAuditHeaders]
  );

  const recordFirestoreAuditEvent = useCallback(
    async (
      token: string | null,
      event: {
        action: FirestoreAuditAction;
        module: FirestoreAuditModule;
        targetKey?: string;
        summary: string;
        details?: string;
        requestMethod?: string;
        context?: Partial<AuditNetworkContext>;
      }
    ) => {
      const canWriteAudit = isSupabaseConfigured
        ? isSupabaseAdminUser(supabaseUser)
        : isFirebaseAdminUser(auth.currentUser);
      if (!canWriteAudit) return;
      try {
        const resolvedContext =
          event.context ?? (token ? await fetchServerAuditContext(token) : {});
        const payload = {
          action: event.action,
          module: event.module,
          targetKey: event.targetKey,
          summary: event.summary,
          details: event.details,
          requestMethod: event.requestMethod,
          context: resolvedContext,
        };
        if (isSupabaseConfigured) {
          await appendSupabaseAuditLog(payload);
        } else {
          await appendFirestoreAuditLog(payload);
        }
      } catch (err) {
        console.error('No se pudo registrar el evento de auditoría:', err);
      }
    },
    [fetchServerAuditContext, supabaseUser]
  );

  const refreshFirestoreAuditLogs = useCallback(async () => {
    const canReadAudit = isSupabaseConfigured
      ? isSupabaseAdminUser(supabaseUser)
      : isFirebaseAdminUser(auth.currentUser);
    if (!canReadAudit) return;
    setLoadingAudit(true);
    setAuditError('');
    try {
      const items = isSupabaseConfigured
        ? await fetchSupabaseAuditLogsOnce()
        : await fetchFirestoreAuditLogsOnce();
      setAuditLogs(items);
    } catch {
      setAuditError('No se pudieron actualizar los registros de auditoría.');
    } finally {
      setLoadingAudit(false);
    }
  }, [supabaseUser]);

  const loadBoldPayments = useCallback(async () => {
    if (!authToken) return;
    setLoadingBoldPayments(true);
    try {
      const data = await fetchJsonIfAvailable<{
        items?: BoldPaymentItem[];
        config?: BoldConfigStatus;
      }>('/api/admin/bold-payments', {
        headers: buildAuditHeaders(authToken),
        cache: 'no-store',
      });
      if (data) {
        setBoldPayments(Array.isArray(data.items) ? data.items : []);
        setBoldConfig(data.config ?? null);
        return;
      }

      if (isSupabaseConfigured && isSupabaseAdminUser(supabaseUser)) {
        const sbItems = await listAdminBoldPaymentsFromSupabase();
        setBoldPayments(sbItems);
        setBoldConfig({
          apiKeyConfigured: Boolean(
            billingSettings.boldPublicApiKey || import.meta.env.VITE_BOLD_API_KEY
          ),
          webhookSecretConfigured: true,
          sandboxMode: false,
          webhookUrl: supabaseProjectUrl
            ? `${supabaseProjectUrl}/functions/v1/bold-webhook`
            : '/api/bold/webhook',
        });
      }
    } finally {
      setLoadingBoldPayments(false);
    }
  }, [authToken, billingSettings.boldPublicApiKey, buildAuditHeaders, supabaseUser]);

  const handleSyncBoldPayment = useCallback(
    async (boldItem: BoldPaymentItem) => {
      if (!authToken) return;
      setSyncingBoldId(boldItem.id);
      try {
        const refLower = boldItem.reference.trim().toLowerCase();
        const refSlug = boldItem.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
        const linkLower = (boldItem.paymentLinkId || '').toLowerCase();
        let matchedInvoice = payments.find(
          (inv) =>
            (boldItem.invoiceId && inv.id === boldItem.invoiceId) ||
            (inv.cedula === boldItem.cedula &&
              (inv.reference.trim().toLowerCase() === refLower ||
                (refSlug &&
                  inv.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase() === refSlug) ||
                (linkLower &&
                  inv.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase().length >= 3 &&
                  linkLower.includes(
                    `-${inv.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase()}-`
                  ))))
        );
        if (!matchedInvoice && (refLower || refSlug.length >= 4)) {
          const refOnlyMatches = payments.filter(
            (inv) =>
              inv.reference.trim().toLowerCase() === refLower ||
              (refSlug.length >= 4 &&
                inv.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase() === refSlug)
          );
          if (refOnlyMatches.length === 1) matchedInvoice = refOnlyMatches[0];
        }

        if (matchedInvoice && !matchedInvoice.isPaid && isFirebaseAdmin) {
          if (isSupabaseConfigured) {
            await togglePaymentPaidInSupabase(matchedInvoice, true);
          } else {
            await togglePaymentPaidInFirestore(matchedInvoice, true);
          }
          onDataChanged?.();
          void recordFirestoreAuditEvent(authToken, {
            action: 'CAMBIAR_ESTADO',
            module: 'PAGOS',
            targetKey: matchedInvoice.cedula,
            summary: `Confirmó pago vía Bold de la factura ${matchedInvoice.reference} (C.C. ${matchedInvoice.cedula})`,
            details: `Webhook Bold ${boldItem.boldPaymentId || boldItem.paymentLinkId} · Método: ${
              boldItem.paymentMethod || 'Bold'
            }`,
            requestMethod: `POST /api/admin/bold-payments/${boldItem.id}/sync`,
          });
        }

        const updated = await fetchJsonIfAvailable<{ item?: BoldPaymentItem }>(
          `/api/admin/bold-payments/${boldItem.id}/sync`,
          {
            method: 'POST',
            headers: buildAuditHeaders(authToken),
          }
        );

        if (updated?.item) {
          setBoldPayments((prev) =>
            prev.map((row) => (row.id === boldItem.id ? updated.item! : row))
          );
          setPaymentNotice({
            type: 'ok',
            text: matchedInvoice
              ? `Factura ${matchedInvoice.reference} (C.C. ${matchedInvoice.cedula}) marcada como pagada desde Bold.`
              : `Transacción Bold ${boldItem.reference || boldItem.paymentLinkId} marcada como sincronizada.`,
          });
        } else if (isSupabaseConfigured) {
          await markBoldPaymentSyncedInSupabase(boldItem.id);
          setBoldPayments((prev) =>
            prev.map((row) =>
              row.id === boldItem.id ? { ...row, firestoreSynced: true } : row
            )
          );
          setPaymentNotice({
            type: 'ok',
            text: matchedInvoice
              ? `Factura ${matchedInvoice.reference} (C.C. ${matchedInvoice.cedula}) marcada como pagada desde Bold.`
              : `Transacción Bold ${boldItem.reference || boldItem.paymentLinkId} marcada como sincronizada.`,
          });
        }
      } catch {
        setPaymentNotice({
          type: 'err',
          text: 'No se pudo sincronizar el pago de Bold con la factura.',
        });
      } finally {
        setSyncingBoldId(null);
      }
    },
    [authToken, buildAuditHeaders, isFirebaseAdmin, onDataChanged, payments, recordFirestoreAuditEvent]
  );

  const handleToggleBoldSandbox = useCallback(
    async (nextSandbox: boolean) => {
      if (!authToken || togglingBoldSandbox) return;
      setTogglingBoldSandbox(true);
      try {
        const res = await fetch(resolveApiUrl('/api/admin/bold-webhook-settings'), {
          method: 'POST',
          headers: {
            ...buildAuditHeaders(authToken),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ sandboxMode: nextSandbox }),
        });
        if (!res.ok) {
          setPaymentNotice({
            type: 'err',
            text: 'No se pudo cambiar el modo de pruebas del webhook Bold.',
          });
          return;
        }
        const json = (await res.json()) as { sandboxMode?: boolean };
        const effective = Boolean(json.sandboxMode);
        setBoldConfig((prev) =>
          prev
            ? {
                ...prev,
                sandboxMode: effective,
                webhookSecretConfigured: prev.webhookSecretConfigured || effective,
              }
            : prev
        );
        setPaymentNotice({
          type: 'ok',
          text: effective
            ? 'Modo pruebas Bold (Sandbox) activado: el webhook ahora acepta firmas de pruebas Bold.'
            : 'Modo producción Bold activado: el webhook solo acepta firmas de producción.',
        });
      } catch {
        setPaymentNotice({
          type: 'err',
          text: 'Error de conexión al actualizar el modo de pruebas Bold.',
        });
      } finally {
        setTogglingBoldSandbox(false);
      }
    },
    [authToken, buildAuditHeaders, togglingBoldSandbox]
  );

  // Automatically sync APPROVED Bold webhooks into unpaid Firestore invoices when admin is connected
  useEffect(() => {
    if (!isFirebaseAdmin || !authToken || boldPayments.length === 0 || payments.length === 0) return;
    const pendingSync = boldPayments.filter(
      (bp) =>
        bp.status === 'APPROVED' &&
        !bp.firestoreSynced &&
        !autoSyncedBoldIdsRef.current.has(bp.id)
    );
    if (pendingSync.length === 0) return;

    for (const bp of pendingSync) {
      const refLower = bp.reference.trim().toLowerCase();
      const refSlug = bp.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      const matched = payments.find(
        (inv) =>
          !inv.isPaid &&
          ((bp.invoiceId && inv.id === bp.invoiceId) ||
            (inv.cedula === bp.cedula &&
              (inv.reference.trim().toLowerCase() === refLower ||
                (refSlug.length >= 3 &&
                  inv.reference.replace(/[^A-Za-z0-9]/g, '').toLowerCase() === refSlug))))
      );
      if (matched) {
        autoSyncedBoldIdsRef.current.add(bp.id);
        void handleSyncBoldPayment(bp);
        break;
      }
    }
  }, [authToken, boldPayments, handleSyncBoldPayment, isFirebaseAdmin, payments]);

  // Check optional backend admin status when overlay opens (non-blocking on static domains)
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const checkStatus = async () => {
      const data = await fetchJsonIfAvailable<{ configured: boolean; authenticated: boolean }>(
        '/api/admin/status',
        { headers: buildAuditHeaders(authToken) }
      );
      if (!active || !data) return;
      setAuthConfigured(data.configured);
      const hasClientAdmin = isSupabaseConfigured
        ? isSupabaseAdminUser(supabaseUser)
        : isFirebaseAdminUser(auth.currentUser);
      if (authToken && !data.authenticated && !hasClientAdmin) {
        setAuthToken(null);
      }
    };
    void checkStatus();
    return () => {
      active = false;
    };
  }, [isOpen, authToken, buildAuditHeaders, supabaseUser]);

  // Real-time listeners for all admin collections (Supabase or Firestore)
  useEffect(() => {
    if (!isOpen || !authToken || !dataAuthReady || !isFirebaseAdmin) {
      if (!isFirebaseAdmin) {
        setPayments([]);
        setPazYSalvos([]);
        setAuditLogs([]);
        setPqrsSubmissions([]);
        setEmpresaSubmissions([]);
      }
      return;
    }

    setLoadingPayments(true);
    setLoadingPaz(true);
    setLoadingAudit(true);
    setLoadingPqrs(true);
    setLoadingEmpresa(true);
    setAuditError('');
    setPqrsError('');
    setEmpresaError('');

    const subscribePaymentsFn = isSupabaseConfigured
      ? subscribeAdminPaymentsSupabase
      : subscribeAdminPayments;
    const subscribePazFn = isSupabaseConfigured
      ? subscribeAdminPazYSalvosSupabase
      : subscribeAdminPazYSalvos;
    const subscribeAuditFn = isSupabaseConfigured
      ? subscribeSupabaseAuditLogs
      : subscribeFirestoreAuditLogs;
    const subscribePqrsFn = isSupabaseConfigured
      ? subscribeAdminPqrsSubmissionsSupabase
      : subscribeAdminPqrsSubmissions;
    const subscribeEmpresaFn = isSupabaseConfigured
      ? subscribeAdminEmpresaSubmissionsSupabase
      : subscribeAdminEmpresaSubmissions;
    const subscribeBillingFn = isSupabaseConfigured
      ? subscribeBillingSettingsSupabase
      : subscribeBillingSettings;

    const unsubPayments = subscribePaymentsFn(
      (items) => {
        setPayments(items);
        setLoadingPayments(false);
      },
      (errMessage) => {
        setPaymentNotice({ type: 'err', text: errMessage });
        setLoadingPayments(false);
      }
    );

    const unsubPaz = subscribePazFn(
      (items) => {
        setPazYSalvos(items);
        setLoadingPaz(false);
      },
      (errMessage) => {
        setPazNotice({ type: 'err', text: errMessage });
        setLoadingPaz(false);
      }
    );

    const unsubAudit = subscribeAuditFn(
      (items) => {
        setAuditLogs(items);
        setLoadingAudit(false);
      },
      () => {
        setAuditError(
          isSupabaseConfigured
            ? 'No se pudo leer el historial de auditoría en Supabase. Verifica tu sesión administradora.'
            : 'No se pudo leer el historial de auditoría en Firestore. Verifica que tu cuenta Google administradora esté activa.'
        );
        setLoadingAudit(false);
      }
    );

    const unsubPqrs = subscribePqrsFn(
      (items) => {
        setPqrsSubmissions(items);
        setLoadingPqrs(false);
      },
      (errMessage) => {
        setPqrsError(errMessage);
        setLoadingPqrs(false);
      }
    );

    const unsubEmpresa = subscribeEmpresaFn(
      (items) => {
        setEmpresaSubmissions(items);
        setLoadingEmpresa(false);
      },
      (errMessage) => {
        setEmpresaError(errMessage);
        setLoadingEmpresa(false);
      }
    );

    const unsubBilling = subscribeBillingFn((settings) => {
      setBillingSettings(settings);
    });

    return () => {
      unsubPayments();
      unsubPaz();
      unsubAudit();
      unsubPqrs();
      unsubEmpresa();
      unsubBilling();
    };
  }, [isOpen, authToken, dataAuthReady, isFirebaseAdmin]);

  // Fetch Bold webhook transactions whenever admin opens Pagos,
  // subscribe to Supabase Realtime on bold_payments, and refresh on tab focus
  useEffect(() => {
    if (!isOpen || !authToken || activeSection !== 'pagos') return;
    void loadBoldPayments();

    const unsubBold =
      isSupabaseConfigured && isSupabaseAdminUser(supabaseUser)
        ? subscribeAdminBoldPaymentsSupabase(() => {
            void loadBoldPayments();
          })
        : () => undefined;

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void loadBoldPayments();
      }
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      unsubBold();
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [isOpen, authToken, activeSection, loadBoldPayments, supabaseUser]);

  // Lock page scroll while full-screen overlay is open
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);


  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAuthError('');
    const trimmedUser = username.trim();
    const trimmedPass = password.trim();
    if (!trimmedUser || !trimmedPass) {
      setAuthError('Ingresa usuario y contraseña.');
      return;
    }

    setAuthLoading(true);
    try {
      if (isSupabaseConfigured) {
        const client = getSupabaseClient();
        if (!client) {
          setAuthError('Supabase no está disponible en este momento.');
          return;
        }
        const emailToUse = trimmedUser.includes('@') ? trimmedUser : SUPABASE_ADMIN_EMAIL;
        const { data, error } = await client.auth.signInWithPassword({
          email: emailToUse,
          password: trimmedPass,
        });
        if (error || !data.session || !data.user) {
          setAuthError(
            error?.message || 'Credenciales incorrectas en Supabase Auth.'
          );
          return;
        }
        if (!isSupabaseAdminUser(data.user)) {
          await client.auth.signOut();
          setAuthError(
            `Debes iniciar sesión con la cuenta administradora autorizada (${SUPABASE_ADMIN_EMAIL}).`
          );
          return;
        }
        setSupabaseUser(data.user);
        setAuthToken(data.session.access_token);
        setUsername('');
        setPassword('');
        void appendSupabaseAuditLog({
          action: 'INICIO_SESION',
          module: 'ACCESO',
          targetKey: data.user.email || 'Panel administrativo',
          summary: 'Inició sesión en el panel administrativo mediante Supabase Auth',
          details: `Acceso verificado (${window.location.hostname})`,
          requestMethod: 'SUPABASE_EMAIL_AUTH',
        });
        return;
      }

      const endpoint = authConfigured === false ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(resolveApiUrl(endpoint), {
        method: 'POST',
        headers: buildAuditHeaders(null, true),
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Credenciales incorrectas.');
        return;
      }
      setAuthConfigured(true);
      setAuthToken(data.token);
      setUsername('');
      setPassword('');
    } catch {
      setAuthError('Error de conexión al verificar credenciales.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setGoogleLoading(true);
    try {
      if (isSupabaseConfigured) {
        const client = getSupabaseClient();
        if (!client) {
          setAuthError('Supabase no está disponible en este momento.');
          return;
        }
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.href,
            queryParams: { prompt: 'select_account' },
          },
        });
        if (error) {
          setAuthError(error.message || 'No se pudo iniciar sesión con Google en Supabase.');
        }
        return;
      }

      const result = await signInWithPopup(auth, googleProvider);
      if (!isFirebaseAdminUser(result.user)) {
        await signOut(auth);
        setAuthError(
          `Debes iniciar sesión con la cuenta administradora autorizada (${PRIMARY_ADMIN_EMAIL}).`
        );
        return;
      }

      const idToken = await result.user.getIdToken();
      setAuthToken(idToken);

      // Optional backend enrichment (works seamlessly even on static hosts like fundacionulep.fun)
      const serverData = await fetchJsonIfAvailable<{
        isAdmin?: boolean;
        auditContext?: Partial<AuditNetworkContext>;
      }>('/api/auth/me?auditLogin=1', {
        headers: buildAuditHeaders(idToken),
      });

      void recordFirestoreAuditEvent(idToken, {
        action: 'INICIO_SESION',
        module: 'ACCESO',
        targetKey: result.user.email || 'Panel administrativo',
        summary: 'Inició sesión en el panel administrativo con Google autorizado',
        details: `Autenticación verificada con Firebase Auth (${window.location.hostname})`,
        requestMethod: 'FIREBASE_GOOGLE_AUTH',
        context: serverData?.auditContext,
      });
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatGoogleAuthError(redirectErr));
          return;
        }
      }
      setAuthError(formatGoogleAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleConnectFirestoreGoogle = async () => {
    setAuditError('');
    setConnectingFirestoreGoogle(true);
    try {
      if (isSupabaseConfigured) {
        const client = getSupabaseClient();
        if (!client) {
          setAuditError('Supabase no está disponible en este momento.');
          return;
        }
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.href,
            queryParams: { prompt: 'select_account' },
          },
        });
        if (error) {
          setAuditError(error.message || 'No se pudo conectar la cuenta Google con Supabase.');
        }
        return;
      }

      const result = await signInWithPopup(auth, googleProvider);
      if (!isFirebaseAdminUser(result.user)) {
        await signOut(auth);
        setAuditError(
          `Debes conectar la cuenta administradora autorizada (${PRIMARY_ADMIN_EMAIL}).`
        );
        return;
      }

      const idToken = await result.user.getIdToken();
      const serverData = await fetchJsonIfAvailable<{
        isAdmin?: boolean;
        auditContext?: Partial<AuditNetworkContext>;
      }>('/api/auth/me?auditLogin=1', {
        headers: buildAuditHeaders(idToken),
      });

      void recordFirestoreAuditEvent(idToken, {
        action: 'INICIO_SESION',
        module: 'ACCESO',
        targetKey: result.user.email || 'Auditoría Firestore',
        summary: 'Conectó cuenta Google autorizada para consultar Firestore',
        details: `Acceso verificado con Firebase Auth (${window.location.hostname})`,
        requestMethod: 'FIREBASE_GOOGLE_AUTH',
        context: serverData?.auditContext,
      });
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuditError(formatGoogleAuthError(redirectErr));
          return;
        }
      }
      setAuditError(formatGoogleAuthError(err));
    } finally {
      setConnectingFirestoreGoogle(false);
    }
  };

  const handleLogout = async () => {
    if (authToken) {
      const canAuditLogout = isSupabaseConfigured
        ? isSupabaseAdminUser(supabaseUser)
        : isFirebaseAdminUser(auth.currentUser);
      if (canAuditLogout) {
        await recordFirestoreAuditEvent(authToken, {
          action: 'CIERRE_SESION',
          module: 'ACCESO',
          targetKey: 'Panel administrativo',
          summary: 'Cerró sesión en el panel administrativo',
          details: 'Sesión finalizada manualmente',
          requestMethod: isSupabaseConfigured ? 'SUPABASE_AUTH_SIGNOUT' : 'POST /api/admin/logout',
        });
      }
      try {
        await fetch(resolveApiUrl('/api/admin/logout'), {
          method: 'POST',
          headers: buildAuditHeaders(authToken),
        });
      } catch {
        // Ignore network errors on logout
      }
    }
    if (isSupabaseConfigured) {
      try {
        const client = getSupabaseClient();
        await client?.auth.signOut();
      } catch {
        // Ignore Supabase sign-out error
      }
      setSupabaseUser(null);
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase sign-out error if signed in with credentials only
    }
    setAuthToken(null);
    setPayments([]);
    setBoldPayments([]);
    setBoldConfig(null);
    setPazYSalvos([]);
    setAuditLogs([]);
    setPqrsSubmissions([]);
    setEmpresaSubmissions([]);
    onClose();
  };

  const handleSavePaymentRecord = async (
    input: SavePaymentInput,
    editingTarget?: PaymentRecord | null
  ): Promise<{ ok: boolean; message: string }> => {
    setPaymentNotice(null);
    if (!authToken) {
      return { ok: false, message: 'Tu sesión administrativa no está activa.' };
    }
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    if (!isFirebaseAdmin) {
      const msg = `Conecta primero tu cuenta Google autorizada para guardar registros en ${dbName}.`;
      setPaymentNotice({ type: 'err', text: msg });
      return { ok: false, message: msg };
    }

    const cleanCedula = input.cedula.replace(/\D/g, '');
    const cleanRef = input.reference.trim().slice(0, 60);
    const cleanAmount = input.amount.trim().slice(0, 40);
    const cleanConcept = input.concept.trim().slice(0, 160);
    const hasDueDate = Boolean(input.hasDueDate);
    const cleanDueDate = hasDueDate ? input.dueDate.trim() : '';

    if (!CEDULA_REGEX.test(cleanCedula)) {
      return {
        ok: false,
        message: 'Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).',
      };
    }

    if (!cleanRef) {
      return { ok: false, message: 'Ingresa el número de referencia del pago.' };
    }

    if (hasDueDate && !DATE_REGEX.test(cleanDueDate)) {
      return {
        ok: false,
        message: 'Selecciona una fecha límite válida o marca la opción "Sin fecha de caducidad".',
      };
    }

    try {
      const payload = {
        cedula: cleanCedula,
        reference: cleanRef,
        amount: cleanAmount,
        concept: cleanConcept,
        isPaid: input.isPaid,
        hasDueDate,
        dueDate: cleanDueDate,
      };
      const isEdit = Boolean(editingTarget);
      const saved = isSupabaseConfigured
        ? editingTarget
          ? await updatePaymentInSupabase(editingTarget, payload)
          : await createPaymentInSupabase(payload)
        : editingTarget
          ? await updatePaymentInFirestore(editingTarget, payload)
          : await createPaymentInFirestore(payload);

      const okMsg = isEdit
        ? `Factura ${saved.reference} actualizada en ${dbName} para la cédula ${cleanCedula}.`
        : `Factura ${saved.reference} registrada en ${dbName} para la cédula ${cleanCedula}.`;
      setPaymentNotice({ type: 'ok', text: okMsg });
      onDataChanged?.();
      void recordFirestoreAuditEvent(authToken, {
        action: isEdit ? 'EDITAR' : 'CREAR',
        module: 'PAGOS',
        targetKey: cleanCedula,
        summary: isEdit
          ? `Editó la factura ${saved.reference} de la cédula ${cleanCedula}`
          : `Registró la factura ${saved.reference} para la cédula ${cleanCedula}`,
        details: `Ref: ${saved.reference} · Estado: ${
          saved.isPaid ? 'Pagado' : 'Pendiente por pagar'
        }${saved.amount ? ` · Valor: ${saved.amount}` : ''}`,
        requestMethod: isSupabaseConfigured ? 'SUPABASE payments' : 'FIRESTORE payments',
      });
      return { ok: true, message: okMsg };
    } catch (error) {
      const errMsg =
        error instanceof Error
          ? error.message
          : `No se pudo guardar el registro de pago en ${dbName}.`;
      setPaymentNotice({ type: 'err', text: errMsg });
      return { ok: false, message: errMsg };
    }
  };

  const handleBulkPaymentsFile = async (file: File) => {
    if (!file || !authToken) return;
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    if (!isFirebaseAdmin) {
      setPaymentNotice({
        type: 'err',
        text: `Conecta primero tu cuenta Google autorizada para cargar usuarios en ${dbName}.`,
      });
      return;
    }

    setPaymentNotice(null);
    setPaymentImporting(true);
    try {
      const content = await file.text();
      const parsed = parseCsvRows(content);
      if (parsed.length === 0) {
        setPaymentNotice({
          type: 'err',
          text: 'El archivo CSV está vacío o no tiene el formato de la plantilla de Pagos.',
        });
        return;
      }

      if (parsed.length > 500) {
        setPaymentNotice({
          type: 'err',
          text: 'Solo se permiten hasta 500 registros por archivo.',
        });
        return;
      }

      let createdCount = 0;
      let updatedCount = 0;
      const errors: string[] = [];
      const existingByKey = new Map<string, PaymentRecord>();
      for (const existingItem of payments) {
        const key = `${existingItem.cedula}::${existingItem.reference.trim().toLowerCase()}`;
        existingByKey.set(key, existingItem);
      }

      for (let i = 0; i < parsed.length; i += 1) {
        const row = parsed[i];
        const rowNum = i + 2;
        const cleanCedula = (row.cedula || row.documento || row.numero_cedula || '').replace(
          /\D/g,
          ''
        );
        const cleanRef = (row.referencia || row.reference || row.ref || '').trim().slice(0, 60);
        const cleanAmount = (row.valor || row.monto || row.amount || '').trim().slice(0, 40);
        const cleanConcept = (row.concepto || row.concept || row.descripcion || '')
          .trim()
          .slice(0, 160);
        const paidRaw = (row.pagado || row.estado || row.is_paid || 'NO')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const isPaid =
          paidRaw === 'si' ||
          paidRaw === 'pagado' ||
          paidRaw === 'true' ||
          paidRaw === '1' ||
          paidRaw === 'yes';

        const rawDue = (row.fecha_limite || row.fecha || row.due_date || '').trim();
        const normalizedDue = rawDue.toLowerCase();
        const noDate =
          !rawDue ||
          normalizedDue === 'sin fecha' ||
          normalizedDue === 'sin fecha limite' ||
          normalizedDue === 'sin fecha límite' ||
          normalizedDue === 'sin caducidad' ||
          normalizedDue === 'n/a' ||
          normalizedDue === '-';

        if (!CEDULA_REGEX.test(cleanCedula)) {
          errors.push(`Fila ${rowNum}: cédula inválida.`);
          continue;
        }
        if (!cleanRef) {
          errors.push(`Fila ${rowNum} (C.C. ${cleanCedula}): falta la referencia.`);
          continue;
        }
        if (!noDate && !DATE_REGEX.test(rawDue)) {
          errors.push(`Fila ${rowNum} (C.C. ${cleanCedula}): fecha límite debe ser AAAA-MM-DD.`);
          continue;
        }

        const rowPayload = {
          cedula: cleanCedula,
          reference: cleanRef,
          amount: cleanAmount,
          concept: cleanConcept,
          isPaid,
          hasDueDate: !noDate,
          dueDate: noDate ? '' : rawDue,
        };
        const lookupKey = `${cleanCedula}::${cleanRef.toLowerCase()}`;
        const matchedExisting = existingByKey.get(lookupKey);

        if (matchedExisting) {
          const updated = isSupabaseConfigured
            ? await updatePaymentInSupabase(matchedExisting, rowPayload)
            : await updatePaymentInFirestore(matchedExisting, rowPayload);
          existingByKey.set(lookupKey, updated);
          updatedCount += 1;
        } else {
          const created = isSupabaseConfigured
            ? await createPaymentInSupabase(rowPayload)
            : await createPaymentInFirestore(rowPayload);
          existingByKey.set(lookupKey, created);
          createdCount += 1;
        }
      }

      const totalOk = createdCount + updatedCount;
      const skipped = errors.length;
      const errSnippet = errors.length > 0 ? ` (${errors[0]})` : '';
      setPaymentNotice({
        type: totalOk > 0 ? 'ok' : 'err',
        text:
          totalOk > 0
            ? `Carga en ${dbName} completada: ${createdCount} nuevo(s), ${updatedCount} actualizado(s)${
                skipped > 0 ? `, ${skipped} omitido(s)${errSnippet}` : ''
              }.`
            : `No se cargó ningún registro. ${skipped} fila(s) omitida(s)${errSnippet}.`,
      });
      onDataChanged?.();
      if (totalOk > 0) {
        void recordFirestoreAuditEvent(authToken, {
          action: 'CARGA_MASIVA',
          module: 'PAGOS',
          targetKey: `${totalOk} usuario(s)`,
          summary: `Cargó masivamente ${totalOk} registro(s) en Pagos`,
          details: `Nuevos: ${createdCount} · Actualizados: ${updatedCount} · Omitidos: ${skipped}`,
          requestMethod: isSupabaseConfigured ? 'SUPABASE payments/bulk' : 'FIRESTORE payment_queries/bulk',
        });
      }
    } catch {
      setPaymentNotice({
        type: 'err',
        text: `Error al leer o subir el archivo CSV a ${dbName}.`,
      });
    } finally {
      setPaymentImporting(false);
    }
  };

  const handleTogglePaymentStatus = async (item: PaymentRecord) => {
    if (!authToken || !isFirebaseAdmin) return;
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    const nextIsPaid = !item.isPaid;
    try {
      if (nextIsPaid) {
        const breakdown = calculateInvoiceBreakdown(item.amount, false, billingSettings);
        if (breakdown.hasChargesApplied && breakdown.totalDisplay) {
          const updatedPayload = {
            cedula: item.cedula,
            reference: item.reference,
            amount: breakdown.totalDisplay,
            concept: item.concept,
            isPaid: true,
            hasDueDate: item.hasDueDate,
            dueDate: item.dueDate,
          };
          if (isSupabaseConfigured) {
            await updatePaymentInSupabase(item, updatedPayload);
          } else {
            await updatePaymentInFirestore(item, updatedPayload);
          }
        } else if (isSupabaseConfigured) {
          await togglePaymentPaidInSupabase(item, true);
        } else {
          await togglePaymentPaidInFirestore(item, true);
        }
      } else if (isSupabaseConfigured) {
        await togglePaymentPaidInSupabase(item, false);
      } else {
        await togglePaymentPaidInFirestore(item, false);
      }
      onDataChanged?.();
      void recordFirestoreAuditEvent(authToken, {
        action: 'CAMBIAR_ESTADO',
        module: 'PAGOS',
        targetKey: item.cedula,
        summary: `Cambió el estado de pago de la factura ${item.reference} (C.C. ${item.cedula})`,
        details: `${item.isPaid ? 'Pagado' : 'Pendiente por pagar'} → ${
          nextIsPaid ? 'Pagado' : 'Pendiente por pagar'
        } · Ref: ${item.reference}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} payments/${item.id}`,
      });
    } catch {
      setPaymentNotice({
        type: 'err',
        text: `No se pudo actualizar el estado del pago en ${dbName}.`,
      });
    }
  };

  const handleSaveBillingSettings = async (input: {
    taxLabel: string;
    taxPercent: number;
    taxFixedCop: number;
    boldPercent: number;
    boldFixedCop: number;
    boldPublicApiKey?: string;
  }): Promise<{ ok: boolean; message: string }> => {
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    if (!authToken || !isFirebaseAdmin) {
      return {
        ok: false,
        message: 'Conecta tu cuenta administradora de Google para guardar esta configuración.',
      };
    }

    try {
      const saved = isSupabaseConfigured
        ? await saveBillingSettingsInSupabase(input)
        : await saveBillingSettingsInFirestore(input);
      setBillingSettings(saved);
      onDataChanged?.();
      const unpaidCount = payments.filter((p) => !p.isPaid).length;
      const paidCount = payments.length - unpaidCount;
      const msg = `Configuración guardada. Aplicada a ${unpaidCount} factura(s) pendiente(s); ${paidCount} factura(s) pagada(s) permanecen sin cambios.`;
      setPaymentNotice({ type: 'ok', text: msg });
      void recordFirestoreAuditEvent(authToken, {
        action: 'EDITAR',
        module: 'PAGOS',
        targetKey: 'billing_settings/global',
        summary: 'Actualizó impuestos y cobros de Bold para facturas pendientes',
        details: `${saved.taxLabel}: ${saved.taxPercent}% + ${formatCopAmount(
          saved.taxFixedCop
        )} · Bold: ${saved.boldPercent}% + ${formatCopAmount(saved.boldFixedCop)} (solo no pagas)`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} billing_settings/global`,
      });
      return { ok: true, message: msg };
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : `No se pudo guardar la configuración de impuestos y Bold en ${dbName}.`;
      setPaymentNotice({ type: 'err', text: msg });
      return { ok: false, message: msg };
    }
  };

  const handleDeletePayment = async (item: PaymentRecord) => {
    if (!authToken || !isFirebaseAdmin) return;
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    try {
      if (isSupabaseConfigured) {
        await deletePaymentInSupabase(item);
      } else {
        await deletePaymentInFirestore(item);
      }
      setPaymentNotice({
        type: 'ok',
        text: `Factura ${item.reference} de la cédula ${item.cedula} eliminada.`,
      });
      onDataChanged?.();
      void recordFirestoreAuditEvent(authToken, {
        action: 'ELIMINAR',
        module: 'PAGOS',
        targetKey: item.cedula,
        summary: `Eliminó la factura ${item.reference} de la cédula ${item.cedula}`,
        details: `Registro eliminado de ${dbName}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} payments/${item.id}`,
      });
    } catch {
      setPaymentNotice({
        type: 'err',
        text: `No se pudo eliminar el registro de pago en ${dbName}.`,
      });
    }
  };

  const handleSavePazYSalvoRecord = async (
    input: SavePazYSalvoInput,
    editingTarget?: PazYSalvoRecord | null
  ): Promise<{ ok: boolean; message: string }> => {
    setPazNotice(null);
    if (!authToken) {
      return { ok: false, message: 'Sesión administrativa no disponible.' };
    }
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    if (!isFirebaseAdmin) {
      const msg =
        `Conecta primero tu cuenta Google autorizada para guardar Paz y Salvos en ${dbName}.`;
      setPazNotice({ type: 'err', text: msg });
      return { ok: false, message: msg };
    }

    const cleanCedula = input.cedula.replace(/\D/g, '');
    const cleanReg = input.registrationNumber.trim().slice(0, 60);
    const cleanName = input.name.trim().slice(0, 140);
    const cleanDesc = input.description.trim().slice(0, 500);
    const cleanUrl = input.downloadUrl.trim().slice(0, 500);

    if (!CEDULA_REGEX.test(cleanCedula)) {
      return {
        ok: false,
        message: 'Ingresa un número de cédula válido (solo dígitos, entre 5 y 15 números).',
      };
    }
    if (!cleanReg) {
      return { ok: false, message: 'Ingresa el número de registro del Paz y Salvo.' };
    }
    if (!cleanName) {
      return { ok: false, message: 'Ingresa el nombre del Paz y Salvo.' };
    }
    if (!HTTPS_URL_REGEX.test(cleanUrl) || sanitizeExternalUrl(cleanUrl) === '#') {
      return {
        ok: false,
        message: 'Ingresa un link de descarga válido que inicie con https://',
      };
    }

    try {
      const isEditing = Boolean(editingTarget);
      const pazPayload = {
        cedula: cleanCedula,
        registrationNumber: cleanReg,
        name: cleanName,
        description: cleanDesc,
        downloadUrl: cleanUrl,
      };
      const saved = isSupabaseConfigured
        ? editingTarget
          ? await updatePazYSalvoInSupabase(editingTarget.id, pazPayload)
          : await createPazYSalvoInSupabase(pazPayload)
        : editingTarget
          ? await updatePazYSalvoInFirestore(
              editingTarget.id,
              pazPayload,
              editingTarget.cedula
            )
          : await createPazYSalvoInFirestore(pazPayload);

      const okMsg = isEditing
        ? `Paz y Salvo "${cleanName}" actualizado para la cédula ${cleanCedula}.`
        : `Paz y Salvo "${cleanName}" agregado para la cédula ${cleanCedula}.`;
      setPazNotice({ type: 'ok', text: okMsg });
      onDataChanged?.();
      void recordFirestoreAuditEvent(authToken, {
        action: isEditing ? 'EDITAR' : 'CREAR',
        module: 'PAZ_Y_SALVO',
        targetKey: `C.C. ${saved.cedula} · ${saved.registrationNumber}`,
        summary: isEditing
          ? `Editó el Paz y Salvo "${saved.name}" (C.C. ${saved.cedula})`
          : `Registró el Paz y Salvo "${saved.name}" (C.C. ${saved.cedula})`,
        details: `Cédula: ${saved.cedula} · Registro N.º ${saved.registrationNumber} · Link: ${saved.downloadUrl}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} paz_y_salvos/${saved.id}`,
      });
      return { ok: true, message: okMsg };
    } catch (error) {
      const errMsg =
        error instanceof Error
          ? error.message
          : `No se pudo guardar el registro de Paz y Salvo en ${dbName}.`;
      setPazNotice({ type: 'err', text: errMsg });
      return { ok: false, message: errMsg };
    }
  };

  const handleBulkPazFile = async (file: File) => {
    if (!file || !authToken) return;
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    if (!isFirebaseAdmin) {
      setPazNotice({
        type: 'err',
        text: `Conecta primero tu cuenta Google autorizada para cargar Paz y Salvos en ${dbName}.`,
      });
      return;
    }

    setPazNotice(null);
    setPazImporting(true);
    try {
      const content = await file.text();
      const parsed = parseCsvRows(content);
      if (parsed.length === 0) {
        setPazNotice({
          type: 'err',
          text: 'El archivo CSV está vacío o no tiene el formato de la plantilla de Paz y Salvo.',
        });
        return;
      }
      if (parsed.length > 500) {
        setPazNotice({
          type: 'err',
          text: 'Solo se permiten hasta 500 registros por archivo.',
        });
        return;
      }

      let created = 0;
      const errors: string[] = [];

      for (let i = 0; i < parsed.length; i += 1) {
        const row = parsed[i];
        const rowNum = i + 2;
        const cedula = (
          row.cedula ||
          row.documento ||
          row.numero_cedula ||
          row.cc ||
          ''
        ).replace(/\D/g, '');
        const registrationNumber = (
          row.numero_registro ||
          row.registro ||
          row.registration_number ||
          ''
        )
          .trim()
          .slice(0, 60);
        const name = (row.nombre || row.name || '').trim().slice(0, 140);
        const description = (row.descripcion || row.description || '').trim().slice(0, 500);
        const downloadUrl = (row.link_descarga || row.link || row.url || row.download_url || '')
          .trim()
          .slice(0, 500);

        if (!CEDULA_REGEX.test(cedula)) {
          errors.push(`Fila ${rowNum}: cédula inválida (solo 5 a 15 dígitos).`);
          continue;
        }
        if (!registrationNumber) {
          errors.push(`Fila ${rowNum} (${cedula}): falta el número de registro.`);
          continue;
        }
        if (!name) {
          errors.push(`Fila ${rowNum} (${registrationNumber}): falta el nombre.`);
          continue;
        }
        if (!HTTPS_URL_REGEX.test(downloadUrl) || sanitizeExternalUrl(downloadUrl) === '#') {
          errors.push(
            `Fila ${rowNum} (${registrationNumber}): link de descarga inválido (debe iniciar con https://).`
          );
          continue;
        }

        if (isSupabaseConfigured) {
          await createPazYSalvoInSupabase({
            cedula,
            registrationNumber,
            name,
            description,
            downloadUrl,
          });
        } else {
          await createPazYSalvoInFirestore({
            cedula,
            registrationNumber,
            name,
            description,
            downloadUrl,
          });
        }
        created += 1;
      }

      const skipped = errors.length;
      const errSnippet = errors.length > 0 ? ` (${errors[0]})` : '';
      setPazNotice({
        type: created > 0 ? 'ok' : 'err',
        text:
          created > 0
            ? `Carga en ${dbName} completada: ${created} Paz y Salvo(s) agregado(s)${
                skipped > 0 ? `, ${skipped} omitido(s)${errSnippet}` : ''
              }.`
            : `No se cargó ningún registro. ${skipped} fila(s) omitida(s)${errSnippet}.`,
      });
      onDataChanged?.();
      if (created > 0) {
        void recordFirestoreAuditEvent(authToken, {
          action: 'CARGA_MASIVA',
          module: 'PAZ_Y_SALVO',
          targetKey: `${created} registro(s)`,
          summary: `Cargó masivamente ${created} registro(s) de Paz y Salvo`,
          details: `Agregados: ${created} · Omitidos: ${skipped}`,
          requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} paz_y_salvos/bulk`,
        });
      }
    } catch {
      setPazNotice({
        type: 'err',
        text: `Error al leer o subir el archivo CSV a ${dbName}.`,
      });
    } finally {
      setPazImporting(false);
    }
  };

  const handleDeletePazRecord = async (deletedItem: PazYSalvoRecord) => {
    if (!authToken || !isFirebaseAdmin) return;
    const dbName = isSupabaseConfigured ? 'Supabase' : 'Firestore';
    try {
      if (isSupabaseConfigured) {
        await deletePazYSalvoInSupabase(deletedItem.id);
      } else {
        await deletePazYSalvoInFirestore(deletedItem.id, deletedItem.cedula);
      }
      setPazNotice({
        type: 'ok',
        text: `Paz y Salvo "${deletedItem.name}" eliminado correctamente.`,
      });
      onDataChanged?.();
      void recordFirestoreAuditEvent(authToken, {
        action: 'ELIMINAR',
        module: 'PAZ_Y_SALVO',
        targetKey: `${deletedItem.cedula ? `C.C. ${deletedItem.cedula} · ` : ''}${deletedItem.registrationNumber}`,
        summary: `Eliminó el Paz y Salvo "${deletedItem.name}"`,
        details: `${deletedItem.cedula ? `Cédula: ${deletedItem.cedula} · ` : ''}Registro N.º ${deletedItem.registrationNumber}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} paz_y_salvos/${deletedItem.id}`,
      });
    } catch {
      setPazNotice({
        type: 'err',
        text: `No se pudo eliminar el Paz y Salvo en ${dbName}.`,
      });
    }
  };

  const handleDownloadPaymentsTemplate = () => {
    downloadCsvTemplate(
      'plantilla_pagos_ulep.csv',
      ['cedula', 'referencia', 'valor', 'concepto', 'pagado', 'fecha_limite'],
      [
        ['1061700001', 'REF-2026-001', '$150.000', 'Cuota de formación', 'NO', '2026-12-15'],
        ['1061700002', 'REF-2026-002', '$200.000', 'Matrícula diplomado', 'SI', ''],
      ]
    );
  };

  const handleDownloadPazTemplate = () => {
    downloadCsvTemplate(
      'plantilla_paz_y_salvo_ulep.csv',
      ['cedula', 'numero_registro', 'nombre', 'descripcion', 'link_descarga'],
      [
        [
          '1061700001',
          'PS-2026-001',
          'Paz y Salvo Académico',
          'Certificado de paz y salvo académico correspondiente al periodo actual.',
          'https://drive.google.com/file/d/ejemplo-academico/view',
        ],
        [
          '1061700001',
          'PS-2026-002',
          'Paz y Salvo Administrativo',
          'Documento oficial de paz y salvo financiero y administrativo.',
          'https://drive.google.com/file/d/ejemplo-administrativo/view',
        ],
      ]
    );
  };

  const logReportExport = (
    moduleName: 'PAGOS' | 'PAZ_Y_SALVO' | 'PQRS' | 'FORM_EMPRESA' | 'AUDITORIA',
    count: number
  ) => {
    if (!authToken) return;
    const moduleLabel = getModuleLabel(moduleName);
    if (moduleName === 'PAGOS' || moduleName === 'PAZ_Y_SALVO' || moduleName === 'AUDITORIA') {
      void fetch(resolveApiUrl('/api/admin/audit-logs/export'), {
        method: 'POST',
        headers: buildAuditHeaders(authToken, true),
        body: JSON.stringify({ module: moduleName, recordCount: count }),
      }).catch(() => {
        // Non-blocking audit record
      });
    }
    void recordFirestoreAuditEvent(authToken, {
      action: 'EXPORTAR',
      module: moduleName,
      targetKey: `Reporte CSV (${count} reg.)`,
      summary: `Exportó reporte CSV de ${moduleLabel}`,
      details: `Total de registros exportados: ${count}`,
      requestMethod: `EXPORT_CSV_${moduleName}`,
    });
  };

  const handleExportPaymentsCsv = (rowsToExport: PaymentRecord[], groupLabel?: string) => {
    if (rowsToExport.length === 0) return;
    const todayStamp = getTodayDateStamp();
    const suffix = groupLabel && groupLabel !== 'todos' ? `_${groupLabel}` : '';
    downloadCsvTemplate(
      `reporte_pagos_ulep${suffix}_${todayStamp}.csv`,
      [
        'cedula',
        'referencia',
        'valor',
        'concepto',
        'estado',
        'fecha_limite',
        'actualizado_por',
        'ultima_actualizacion',
      ],
      rowsToExport.map((item) => [
        item.cedula,
        item.reference,
        item.amount,
        item.concept,
        item.isPaid
          ? 'Pagado'
          : isPaymentOverdue(item, todayStamp)
          ? 'En mora'
          : 'Falta por pagar',
        item.hasDueDate && item.dueDate ? item.dueDate : 'Sin fecha de caducidad',
        item.updatedBy,
        item.updatedAt ? formatDateTime(item.updatedAt) : '',
      ])
    );
    logReportExport('PAGOS', rowsToExport.length);
  };

  const handleExportPazCsv = (rowsToExport: PazYSalvoRecord[], groupLabel?: string) => {
    if (rowsToExport.length === 0) return;
    const suffix = groupLabel && groupLabel !== 'todos' ? `_${groupLabel}` : '';
    downloadCsvTemplate(
      `reporte_paz_y_salvo_ulep${suffix}_${getTodayDateStamp()}.csv`,
      [
        'cedula',
        'numero_registro',
        'nombre',
        'descripcion',
        'link_descarga',
        'publicado',
        'creado_por',
        'fecha_creacion',
      ],
      rowsToExport.map((item) => [
        item.cedula,
        item.registrationNumber,
        item.name,
        item.description,
        item.downloadUrl,
        item.isPublished ? 'SI' : 'NO',
        item.createdBy,
        item.createdAt ? formatDateTime(item.createdAt) : '',
      ])
    );
    logReportExport('PAZ_Y_SALVO', rowsToExport.length);
  };

  const handleExportAuditCsv = (rowsToExport: FirestoreAuditLogRecord[]) => {
    if (rowsToExport.length === 0) return;
    downloadCsvTemplate(
      `reporte_auditoria_ulep_${getTodayDateStamp()}.csv`,
      [
        'id',
        'fecha_hora',
        'accion',
        'modulo',
        'objetivo',
        'resumen',
        'detalles',
        'usuario',
        'direccion_ip',
        'ubicacion_aproximada',
        'equipo',
        'zona_horaria',
        'idioma',
        'pantalla',
        'ruta',
      ],
      rowsToExport.map((entry) => [
        entry.id,
        formatDateTime(entry.createdAt),
        getActionMeta(entry.action).label,
        getModuleLabel(entry.module),
        entry.targetKey,
        entry.summary,
        entry.details,
        entry.actor,
        entry.ipAddress,
        entry.location,
        entry.deviceInfo,
        entry.timezone,
        entry.locale,
        entry.screenInfo,
        entry.requestMethod,
      ])
    );
    logReportExport('AUDITORIA', rowsToExport.length);
  };

  const handleTogglePqrsStatus = async (record: PqrsSubmissionRecord, nextStatus: PqrsStatus) => {
    if (!authToken || !isFirebaseAdmin) return;
    setPqrsError('');
    setUpdatingPqrsId(record.id);
    try {
      if (isSupabaseConfigured) {
        await updatePqrsStatusInSupabase(record.id, nextStatus);
      } else {
        await updatePqrsStatusInFirestore(record.id, nextStatus);
      }
      void recordFirestoreAuditEvent(authToken, {
        action: 'CAMBIAR_ESTADO',
        module: 'PQRS',
        targetKey: record.radicado || record.id,
        summary:
          nextStatus === 'HECHO'
            ? `Marcó como hecha la solicitud PQRS ${record.radicado}`
            : `Reabrió la solicitud PQRS ${record.radicado}`,
        details: `${record.fullName} · ${record.pqrsType} · Estado: ${record.status} → ${nextStatus}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} pqrs_submissions/${record.id}`,
      });
    } catch (err) {
      setPqrsError(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado de la PQRS.'
      );
    } finally {
      setUpdatingPqrsId(null);
    }
  };

  const handleDeletePqrs = async (record: PqrsSubmissionRecord) => {
    if (!authToken || !isFirebaseAdmin) return;
    setPqrsError('');
    setUpdatingPqrsId(record.id);
    try {
      if (isSupabaseConfigured) {
        await deletePqrsSubmissionInSupabase(record.id);
      } else {
        await deletePqrsSubmissionInFirestore(record.id);
      }
      void recordFirestoreAuditEvent(authToken, {
        action: 'ELIMINAR',
        module: 'PQRS',
        targetKey: record.radicado || record.id,
        summary: `Eliminó la solicitud PQRS ${record.radicado}`,
        details: `Solicitante: ${record.fullName} · ${record.subject}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} pqrs_submissions/${record.id}`,
      });
    } catch (err) {
      setPqrsError(err instanceof Error ? err.message : 'No se pudo eliminar la solicitud PQRS.');
    } finally {
      setUpdatingPqrsId(null);
    }
  };

  const handleExportPqrsCsv = (rowsToExport: PqrsSubmissionRecord[]) => {
    if (rowsToExport.length === 0) return;
    downloadCsvTemplate(
      `reporte_pqrs_ulep_${getTodayDateStamp()}.csv`,
      [
        'radicado',
        'estado',
        'tipo',
        'area',
        'nombre_completo',
        'documento',
        'correo',
        'telefono',
        'asunto',
        'descripcion',
        'fecha_radicacion',
        'atendido_por',
      ],
      rowsToExport.map((item) => [
        item.radicado,
        item.status === 'HECHO' ? 'Hecho' : 'Pendiente',
        item.pqrsType,
        item.area,
        item.fullName,
        item.documentNumber,
        item.email,
        item.phone,
        item.subject,
        item.message,
        formatDateTime(item.createdAt),
        item.completedBy,
      ])
    );
    logReportExport('PQRS', rowsToExport.length);
  };

  const handleDeleteEmpresa = async (record: EmpresaSubmissionRecord) => {
    if (!authToken || !isFirebaseAdmin) return;
    setEmpresaError('');
    setDeletingEmpresaId(record.id);
    try {
      if (isSupabaseConfigured) {
        await deleteEmpresaSubmissionInSupabase(record.id);
      } else {
        await deleteEmpresaSubmissionInFirestore(record.id);
      }
      void recordFirestoreAuditEvent(authToken, {
        action: 'ELIMINAR',
        module: 'FORM_EMPRESA',
        targetKey: record.companyName || record.id,
        summary: `Eliminó el formulario empresarial de ${record.companyName}`,
        details: `Contacto: ${record.contactName} · ${record.requestType}`,
        requestMethod: `${isSupabaseConfigured ? 'SUPABASE' : 'FIRESTORE'} empresa_submissions/${record.id}`,
      });
    } catch (err) {
      setEmpresaError(
        err instanceof Error ? err.message : 'No se pudo eliminar el formulario de empresa.'
      );
    } finally {
      setDeletingEmpresaId(null);
    }
  };

  const handleExportEmpresaCsv = (rowsToExport: EmpresaSubmissionRecord[]) => {
    if (rowsToExport.length === 0) return;
    downloadCsvTemplate(
      `reporte_form_empresa_ulep_${getTodayDateStamp()}.csv`,
      [
        'fecha_hora_envio',
        'empresa',
        'nit',
        'contacto',
        'cargo',
        'correo',
        'telefono',
        'tipo_convenio',
        'detalles',
      ],
      rowsToExport.map((item) => [
        formatDateTime(item.createdAt),
        item.companyName,
        item.nit,
        item.contactName,
        item.role,
        item.email,
        item.phone,
        item.requestType,
        item.details,
      ])
    );
    logReportExport('FORM_EMPRESA', rowsToExport.length);
  };

  // Full-screen Login View
  if (!authToken) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Acceso administrativo"
        className="fixed inset-0 z-50 bg-surface flex flex-col"
      >
        <div className="flex items-center justify-end p-5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-ink-muted hover:bg-surface-secondary hover:text-brand-dark transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cerrar</span>
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 pb-16">
          <div className="w-full max-w-sm">
            <h2 className="text-2xl font-extrabold text-brand-dark tracking-tight text-center">
              {authConfigured === false ? 'Activar acceso administrativo' : 'Ingreso administrativo'}
            </h2>
            <p className="text-sm text-ink-muted text-center mt-2">
              {authConfigured === false
                ? 'Define el usuario y contraseña administrativa por primera vez para ingresar.'
                : 'Ingresa tu usuario y contraseña para administrar Pagos y Paz y Salvo.'}
            </p>

            <form onSubmit={handleLoginSubmit} className="mt-7 space-y-4" noValidate>
              {authError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-username"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Usuario
                </label>
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ingresa tu usuario"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Contraseña
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 px-4 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer"
              >
                {authLoading
                  ? 'Verificando...'
                  : authConfigured === false
                  ? 'Guardar credenciales e ingresar'
                  : 'Ingresar'}
              </button>
            </form>

            <div className="mt-5 pt-5 border-t border-border-subtle">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="w-full py-2.5 px-4 rounded-lg border border-border-subtle bg-surface hover:bg-surface-secondary disabled:opacity-60 text-ink text-xs font-semibold transition-colors cursor-pointer"
              >
                {googleLoading ? 'Verificando cuenta Google...' : 'Ingresar con Google autorizado'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Full-Screen Admin Panel with Left Sidebar
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Panel administrativo de Trámites"
      className="fixed inset-0 z-50 bg-surface flex flex-col md:flex-row overflow-hidden"
    >
      {/* Left Sidebar Navigation */}
      <aside
        className={`w-full ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-64'
        } shrink-0 bg-brand-dark text-on-brand border-b md:border-b-0 md:border-r border-brand-dark flex flex-col justify-between transition-all duration-200`}
      >
        <div>
          <div
            className={`${
              sidebarCollapsed ? 'px-3 py-4 justify-between md:justify-center' : 'px-5 py-5 justify-between'
            } border-b border-on-brand/15 flex items-center gap-2`}
          >
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-accent truncate">La Fundación ULEP</p>
                <h2 className="text-base font-extrabold text-on-brand tracking-tight truncate">
                  Administración
                </h2>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
              title={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
              className="p-2 rounded-lg text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand transition-colors cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>

            <div className="flex items-center gap-1 md:hidden">
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                className="p-2 rounded-lg text-red-200 hover:bg-red-500/20 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar panel"
                title="Cerrar panel"
                className="p-2 rounded-lg text-on-brand/80 hover:bg-on-brand/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <nav
            aria-label="Opciones administrativas"
            className={
              sidebarCollapsed
                ? 'p-2 flex flex-row justify-around md:flex-col md:items-center gap-1.5'
                : 'p-3 grid grid-cols-2 md:flex md:flex-col gap-1.5'
            }
          >
            <button
              type="button"
              onClick={() => handleSelectSection('pagos')}
              title="Pagos"
              aria-label="Pagos"
              className={`relative flex items-center ${
                sidebarCollapsed ? 'justify-center w-11 h-11 p-0' : 'gap-2.5 px-3.5 py-2.5'
              } rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'pagos'
                  ? 'bg-brand text-on-brand'
                  : 'text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand'
              }`}
            >
              <ReceiptText className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Pagos</span>}
            </button>

            <button
              type="button"
              onClick={() => handleSelectSection('paz-y-salvo')}
              title="Paz y Salvo"
              aria-label="Paz y Salvo"
              className={`relative flex items-center ${
                sidebarCollapsed ? 'justify-center w-11 h-11 p-0' : 'gap-2.5 px-3.5 py-2.5'
              } rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'paz-y-salvo'
                  ? 'bg-brand text-on-brand'
                  : 'text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand'
              }`}
            >
              <FileCheck2 className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Paz y Salvo</span>}
            </button>

            <button
              type="button"
              onClick={() => handleSelectSection('pqrs')}
              title="PQRS"
              aria-label="PQRS"
              className={`relative flex items-center ${
                sidebarCollapsed
                  ? 'justify-center w-11 h-11 p-0'
                  : 'justify-between gap-2 px-3.5 py-2.5'
              } rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'pqrs'
                  ? 'bg-brand text-on-brand'
                  : 'text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <MessageSquareWarning className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span>PQRS</span>}
              </span>
              {pqrsSubmissions.filter((item) => item.status === 'PENDIENTE').length > 0 &&
                (sidebarCollapsed ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent"
                  />
                ) : (
                  <span className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-accent text-ink">
                    {pqrsSubmissions.filter((item) => item.status === 'PENDIENTE').length}
                  </span>
                ))}
            </button>

            <button
              type="button"
              onClick={() => handleSelectSection('form-empresa')}
              title="Form Empresa"
              aria-label="Form Empresa"
              className={`relative flex items-center ${
                sidebarCollapsed
                  ? 'justify-center w-11 h-11 p-0'
                  : 'justify-between gap-2 px-3.5 py-2.5'
              } rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'form-empresa'
                  ? 'bg-brand text-on-brand'
                  : 'text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Building2 className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span>Form Empresa</span>}
              </span>
              {empresaSubmissions.length > 0 &&
                (sidebarCollapsed ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent"
                  />
                ) : (
                  <span
                    className={`text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                      activeSection === 'form-empresa'
                        ? 'bg-accent text-ink'
                        : 'bg-on-brand/15 text-on-brand'
                    }`}
                  >
                    {empresaSubmissions.length}
                  </span>
                ))}
            </button>


            <button
              type="button"
              onClick={() => handleSelectSection('auditoria')}
              title="Auditoría"
              aria-label="Auditoría"
              className={`relative flex items-center ${
                sidebarCollapsed ? 'justify-center w-11 h-11 p-0' : 'gap-2.5 px-3.5 py-2.5'
              } rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'auditoria'
                  ? 'bg-brand text-on-brand'
                  : 'text-on-brand/80 hover:bg-on-brand/10 hover:text-on-brand'
              }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Auditoría</span>}
            </button>
          </nav>
        </div>

        <div
          className={`hidden md:flex flex-col ${
            sidebarCollapsed ? 'items-center p-2.5' : 'p-4'
          } gap-2 border-t border-on-brand/15`}
        >
          <button
            type="button"
            onClick={onClose}
            title="Volver a Trámites"
            aria-label="Volver a Trámites"
            className={`${
              sidebarCollapsed ? 'w-11 h-11 p-0' : 'w-full px-3.5 py-2 gap-2'
            } flex items-center justify-center rounded-lg border border-on-brand/25 bg-on-brand/10 hover:bg-on-brand/20 text-on-brand text-xs font-semibold transition-colors cursor-pointer`}
          >
            <X className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Volver a Trámites</span>}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className={`${
              sidebarCollapsed ? 'w-11 h-11 p-0' : 'w-full px-3.5 py-2 gap-2'
            } flex items-center justify-center rounded-lg text-red-200 hover:bg-red-500/20 hover:text-on-brand text-xs font-semibold transition-colors cursor-pointer`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Right Main Admin Workspace */}
      <div className="flex-1 overflow-y-auto bg-surface">
        {activeSection === 'pagos' ? (
          <AdminPagosSection
            payments={payments}
            loading={loadingPayments}
            isFirebaseAdmin={isFirebaseAdmin}
            importing={paymentImporting}
            notice={paymentNotice}
            boldPayments={boldPayments}
            boldConfig={boldConfig}
            loadingBoldPayments={loadingBoldPayments}
            syncingBoldId={syncingBoldId}
            billingSettings={billingSettings}
            onSaveBillingSettings={handleSaveBillingSettings}
            onClearNotice={() => setPaymentNotice(null)}
            onSavePayment={handleSavePaymentRecord}
            onUploadBulkFile={handleBulkPaymentsFile}
            onDownloadTemplate={handleDownloadPaymentsTemplate}
            onExportCsv={handleExportPaymentsCsv}
            onToggleStatus={handleTogglePaymentStatus}
            onDeletePayment={handleDeletePayment}
            onRefreshBoldPayments={() => void loadBoldPayments()}
            onSyncBoldPayment={handleSyncBoldPayment}
            onToggleBoldSandbox={handleToggleBoldSandbox}
            togglingBoldSandbox={togglingBoldSandbox}
            formatSpanishDate={formatSpanishDate}
            formatDateTime={formatDateTime}
            getTodayDateStamp={getTodayDateStamp}
            topBanner={
              !isFirebaseAdmin ? (
                <div className="rounded-xl border border-border-subtle bg-surface-secondary p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-ink-muted leading-relaxed">
                      <p className="font-bold text-brand-dark">
                        Conecta tu cuenta administradora para operar en{' '}
                        {isSupabaseConfigured ? 'Supabase' : 'Firestore'}
                      </p>
                      <p className="mt-0.5">
                        Inicia sesión con la cuenta Google autorizada (
                        {isSupabaseConfigured ? SUPABASE_ADMIN_EMAIL : PRIMARY_ADMIN_EMAIL}) para
                        ver, registrar y actualizar datos en tiempo real.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={connectingFirestoreGoogle}
                      onClick={handleConnectFirestoreGoogle}
                      className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {connectingFirestoreGoogle ? 'Conectando...' : 'Conectar con Google'}
                    </button>
                  </div>
                  {auditError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{auditError}</span>
                    </p>
                  )}
                </div>
              ) : undefined
            }
          />
        ) : activeSection === 'paz-y-salvo' ? (
          <AdminPazYSalvoSection
            items={pazYSalvos}
            loading={loadingPaz}
            isFirebaseAdmin={isFirebaseAdmin}
            importing={pazImporting}
            notice={pazNotice}
            onClearNotice={() => setPazNotice(null)}
            onSavePaz={handleSavePazYSalvoRecord}
            onUploadBulkFile={handleBulkPazFile}
            onDownloadTemplate={handleDownloadPazTemplate}
            onExportCsv={handleExportPazCsv}
            onDeletePaz={handleDeletePazRecord}
            formatDateTime={formatDateTime}
            topBanner={
              !isFirebaseAdmin ? (
                <div className="rounded-xl border border-border-subtle bg-surface-secondary p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-ink-muted leading-relaxed">
                      <p className="font-bold text-brand-dark">
                        Conecta tu cuenta administradora para operar en{' '}
                        {isSupabaseConfigured ? 'Supabase' : 'Firestore'}
                      </p>
                      <p className="mt-0.5">
                        Inicia sesión con la cuenta Google autorizada (
                        {isSupabaseConfigured ? SUPABASE_ADMIN_EMAIL : PRIMARY_ADMIN_EMAIL}) para
                        ver, registrar y actualizar datos en tiempo real.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={connectingFirestoreGoogle}
                      onClick={handleConnectFirestoreGoogle}
                      className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {connectingFirestoreGoogle ? 'Conectando...' : 'Conectar con Google'}
                    </button>
                  </div>
                  {auditError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{auditError}</span>
                    </p>
                  )}
                </div>
              ) : undefined
            }
          />
        ) : (
        <div
          className={`${
            activeSection === 'auditoria' ||
            activeSection === 'pqrs' ||
            activeSection === 'form-empresa'
              ? 'max-w-5xl'
              : 'max-w-4xl'
          } mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6`}
        >
          {!isFirebaseAdmin &&
            (activeSection === 'pqrs' || activeSection === 'form-empresa') && (
            <div className="rounded-xl border border-border-subtle bg-surface-secondary p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-ink-muted leading-relaxed">
                  <p className="font-bold text-brand-dark">
                    Conecta tu cuenta administradora para operar en{' '}
                    {isSupabaseConfigured ? 'Supabase' : 'Firestore'}
                  </p>
                  <p className="mt-0.5">
                    Inicia sesión con la cuenta Google autorizada (
                    {isSupabaseConfigured ? SUPABASE_ADMIN_EMAIL : PRIMARY_ADMIN_EMAIL}) para ver,
                    registrar y actualizar datos en tiempo real.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={connectingFirestoreGoogle}
                  onClick={handleConnectFirestoreGoogle}
                  className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {connectingFirestoreGoogle ? 'Conectando...' : 'Conectar con Google'}
                </button>
              </div>
              {auditError && (
                <p role="alert" className="text-xs font-medium text-red-700 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{auditError}</span>
                </p>
              )}
            </div>
          )}


          {/* PQRS SECTION */}
          {activeSection === 'pqrs' && (
            <AdminPqrsSection
              items={pqrsSubmissions}
              loading={loadingPqrs}
              error={pqrsError}
              isFirebaseAdmin={isFirebaseAdmin}
              updatingId={updatingPqrsId}
              onToggleStatus={(record, nextStatus) => void handleTogglePqrsStatus(record, nextStatus)}
              onDelete={(record) => void handleDeletePqrs(record)}
              onExportCsv={handleExportPqrsCsv}
              formatDateTime={formatDateTime}
            />
          )}

          {/* FORM EMPRESA SECTION */}
          {activeSection === 'form-empresa' && (
            <AdminEmpresaSection
              items={empresaSubmissions}
              loading={loadingEmpresa}
              error={empresaError}
              isFirebaseAdmin={isFirebaseAdmin}
              deletingId={deletingEmpresaId}
              onDelete={(record) => void handleDeleteEmpresa(record)}
              onExportCsv={handleExportEmpresaCsv}
              formatDateTime={formatDateTime}
            />
          )}

          {/* AUDITORIA SECTION (FIRESTORE TABLE VIEW) */}
          {activeSection === 'auditoria' && (
            <AuditLogsTableSection
              logs={auditLogs}
              loading={loadingAudit}
              error={auditError}
              isFirebaseAdmin={isFirebaseAdmin}
              connectingGoogle={connectingFirestoreGoogle}
              geoStatus={geoStatus}
              onConnectGoogle={handleConnectFirestoreGoogle}
              onRequestGps={requestExactLocation}
              onRefresh={() => void refreshFirestoreAuditLogs()}
              onExportCsv={handleExportAuditCsv}
              formatDateTime={formatDateTime}
              getActionMeta={getActionMeta}
              getModuleLabel={getModuleLabel}
            />
          )}
        </div>
        )}
      </div>
    </div>
  );
}
