import {
  getSupabaseClient,
  getVerifiedSupabaseAdminSession,
} from '../lib/supabase';
import type {
  FirestoreAuditAction,
  FirestoreAuditLogCreateInput,
  FirestoreAuditLogRecord,
  FirestoreAuditModule,
} from './firestoreAudit';

const ALLOWED_ACTIONS = new Set<FirestoreAuditAction>([
  'CREAR',
  'EDITAR',
  'CAMBIAR_ESTADO',
  'ELIMINAR',
  'CARGA_MASIVA',
  'EXPORTAR',
  'INICIO_SESION',
  'CIERRE_SESION',
]);

const ALLOWED_MODULES = new Set<FirestoreAuditModule>([
  'PAGOS',
  'PAZ_Y_SALVO',
  'PQRS',
  'FORM_EMPRESA',
  'AUDITORIA',
  'ACCESO',
]);

interface AuditLogRow {
  id: string;
  action: string;
  module: string;
  target_key: string;
  actor: string;
  actor_uid: string;
  summary: string;
  details: string;
  ip_address: string;
  location: string;
  device_info: string;
  timezone: string;
  locale: string;
  screen_info: string;
  request_method: string;
  created_at: string;
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const cleaned = String(value ?? '')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function mapRowToAuditRecord(row: AuditLogRow): FirestoreAuditLogRecord {
  return {
    id: String(row.id),
    action: String(row.action ?? ''),
    module: String(row.module ?? ''),
    targetKey: String(row.target_key ?? ''),
    actor: String(row.actor ?? 'Administrador'),
    actorUid: String(row.actor_uid ?? ''),
    summary: String(row.summary ?? ''),
    details: String(row.details ?? ''),
    ipAddress: String(row.ip_address ?? 'No disponible'),
    location: String(row.location ?? 'No determinada'),
    deviceInfo: String(row.device_info ?? ''),
    timezone: String(row.timezone ?? ''),
    locale: String(row.locale ?? ''),
    screenInfo: String(row.screen_info ?? ''),
    requestMethod: String(row.request_method ?? ''),
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function appendSupabaseAuditLog(
  input: FirestoreAuditLogCreateInput
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const session = await getVerifiedSupabaseAdminSession();
  if (!session) return false;

  const action: FirestoreAuditAction = ALLOWED_ACTIONS.has(input.action)
    ? input.action
    : 'EDITAR';
  const moduleName: FirestoreAuditModule = ALLOWED_MODULES.has(input.module)
    ? input.module
    : 'AUDITORIA';

  const fallbackTz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'No disponible';
    } catch {
      return 'No disponible';
    }
  })();

  const fallbackLocale =
    typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'es-CO';
  const fallbackScreen =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : 'No disponible';

  const { error } = await client.from('audit_logs').insert({
    action,
    module: moduleName,
    target_key: clampString(input.targetKey, 120, ''),
    actor: clampString(session.user.email, 160, 'Administrador'),
    actor_uid: clampString(session.user.id, 128, session.user.id),
    summary: clampString(input.summary, 240, 'Acción administrativa registrada'),
    details: clampString(input.details, 600, ''),
    ip_address: clampString(input.context?.ipAddress, 80, 'No disponible'),
    location: clampString(input.context?.location, 180, 'No determinada'),
    device_info: clampString(input.context?.deviceInfo, 160, ''),
    timezone: clampString(input.context?.timezone, 64, fallbackTz),
    locale: clampString(input.context?.locale, 20, fallbackLocale),
    screen_info: clampString(input.context?.screenInfo, 30, fallbackScreen),
    request_method: clampString(
      input.requestMethod || input.context?.requestMethod,
      120,
      'SUPABASE_API'
    ),
  });

  return !error;
}

export function subscribeSupabaseAuditLogs(
  onData: (records: FirestoreAuditLogRecord[]) => void,
  onError?: (friendlyMessage: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData([]);
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300);
    if (!active) return;
    if (error) {
      onError?.('No se pudieron leer los registros de auditoría en Supabase.');
      return;
    }
    onData(((data ?? []) as AuditLogRow[]).map(mapRowToAuditRecord));
  };

  void load();

  const channel = client
    .channel(`admin-audit-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_logs' }, () => {
      void load();
    })
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function fetchSupabaseAuditLogsOnce(): Promise<FirestoreAuditLogRecord[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const session = await getVerifiedSupabaseAdminSession();
  if (!session) return [];

  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) {
    throw new Error(error.message || 'No se pudieron consultar los registros de auditoría.');
  }
  return ((data ?? []) as AuditLogRow[]).map(mapRowToAuditRecord);
}
