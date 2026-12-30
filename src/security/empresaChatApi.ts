import {
  API_BASE_URL,
  resolveApiUrl,
  shouldUseSameOriginApi,
} from '../lib/apiUrl';
import {
  getVerifiedSupabaseAdminSession,
  isSupabaseConfigured,
  signInSupabasePanelAccount,
  SUPABASE_ADMIN_EMAIL,
  getSupabaseClient,
} from '../lib/supabase';
import { auth } from './firebase';
import {
  buildFirebaseEmpresaOwnerProfile,
  fsAddEmpresaInternalNote,
  fsCreatePublicChatEventSource,
  fsCreatePublicChatSession,
  fsDeleteEmpresaInternalNote,
  fsDeleteEmpresaSession,
  fsFetchEmpresaFlow,
  fsFetchEmpresaFlowsCatalog,
  fsFetchEmpresaLineData,
  fsFetchEmpresaSessionMessages,
  fsFetchEmpresaSessions,
  fsFetchEmpresaShortcuts,
  fsFetchPublicChatConfig,
  fsFetchPublicChatSession,
  fsGetEmpresaAuthStatus,
  fsMarkEmpresaSessionRead,
  fsMarkPublicSessionRead,
  fsOpenEmpresaEventSource,
  fsSaveEmpresaFlow,
  fsSaveEmpresaFlowsCatalog,
  fsSaveEmpresaLineData,
  fsSaveEmpresaSessionContact,
  fsSaveEmpresaShortcuts,
  fsSendEmpresaReply,
  fsSendPublicVisitorMessage,
  fsSignInEmpresaGoogle,
  fsSignOutEmpresaGoogle,
  fsUpdateEmpresaSessionStatus,
} from './firestoreEmpresaChat';
import type {
  ChatFlowDefinition,
  ChatQuickShortcut,
  ChatSessionStatus,
  EmpresaChatMessageDTO,
  EmpresaChatSessionDTO,
  EmpresaLineStats,
  EmpresaOperatorProfile,
  EmpresaPermissions,
  InternalChatNote,
  PublicChatConfig,
  SavedChatFlow,
  VisitorContactInfo,
} from '../types/empresaChat';

export const VISITOR_SESSION_STORAGE_KEY = 'ulep_live_chat_session_v2';

export const hasEmpresaBackendServer = shouldUseSameOriginApi() || Boolean(API_BASE_URL);
export const isEmpresaFirestoreMode = !hasEmpresaBackendServer;

export interface StoredVisitorSession {
  sessionId: string;
  visitorName: string;
  topic: string;
}

export function loadStoredVisitorSession(): StoredVisitorSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VISITOR_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVisitorSession>;
    if (
      typeof parsed.sessionId === 'string' &&
      /^chat_[A-Za-z0-9_-]{18,64}$/.test(parsed.sessionId) &&
      typeof parsed.visitorName === 'string' &&
      parsed.visitorName.trim()
    ) {
      return {
        sessionId: parsed.sessionId,
        visitorName: parsed.visitorName.trim(),
        topic: (parsed.topic || 'Información general').trim(),
      };
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

export function saveStoredVisitorSession(session: StoredVisitorSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(VISITOR_SESSION_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(VISITOR_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage issues
  }
}

export function buildWhatsappRedirectUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D+/g, '') || '573169008561';
  const encoded = encodeURIComponent(
    message.trim() || 'Hola Fundación ULEP, me gustaría recibir información.'
  );
  return `https://wa.me/${digits}?text=${encoded}`;
}

async function apiJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(
      'No se pudo conectar con el servidor de Modo Empresa. Verifica tu conexión o la URL del servidor.'
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson
    ? ((await res.json().catch(() => ({}))) as Record<string, unknown>)
    : {};

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : !isJson && (res.status === 404 || res.status === 405)
          ? 'El servicio de Modo Empresa no respondió en este dominio. Ingresa con Google autorizado para operar en la nube.'
          : 'Ocurrió un error al comunicarse con el servidor.';
    throw new Error(errMsg);
  }

  if (!isJson) {
    throw new Error(
      'El servidor devolvió una respuesta no válida. Utiliza el acceso directo en la nube de Modo Empresa.'
    );
  }

  return data as T;
}

// ============================================================================
// PUBLIC VISITOR API
// ============================================================================

export async function fetchPublicChatConfig(): Promise<PublicChatConfig> {
  if (isEmpresaFirestoreMode) {
    return fsFetchPublicChatConfig();
  }
  const res = await apiJson<{ config: PublicChatConfig }>('/api/chat/public/config');
  return res.config;
}

export async function createPublicChatSession(input: {
  visitorName: string;
  topic: string;
  firstMessage: string;
  flowSummary?: string;
}): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  if (isEmpresaFirestoreMode) {
    return fsCreatePublicChatSession(input);
  }
  return apiJson('/api/chat/public/sessions', {
    method: 'POST',
    body: input,
  });
}

export async function fetchPublicChatSession(
  sessionId: string
): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  if (isEmpresaFirestoreMode) {
    return fsFetchPublicChatSession(sessionId);
  }
  return apiJson(`/api/chat/public/sessions/${encodeURIComponent(sessionId)}`);
}

export async function sendPublicVisitorMessage(
  sessionId: string,
  input: { visitorName?: string; text: string }
): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO }> {
  if (isEmpresaFirestoreMode) {
    return fsSendPublicVisitorMessage(sessionId, input);
  }
  return apiJson(`/api/chat/public/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    body: input,
  });
}

export async function markPublicSessionRead(sessionId: string): Promise<void> {
  if (isEmpresaFirestoreMode) {
    await fsMarkPublicSessionRead(sessionId);
    return;
  }
  await apiJson(`/api/chat/public/sessions/${encodeURIComponent(sessionId)}/read`, {
    method: 'POST',
  });
}

export function createPublicChatEventSource(sessionId: string | null): EventSource {
  if (isEmpresaFirestoreMode) {
    return fsCreatePublicChatEventSource(sessionId);
  }
  const url = sessionId
    ? resolveApiUrl(`/api/chat/public/stream?sessionId=${encodeURIComponent(sessionId)}`)
    : resolveApiUrl('/api/chat/public/stream');
  return new EventSource(url);
}

function buildSupabaseEmpresaOwnerProfile(username?: string): EmpresaOperatorProfile {
  const now = new Date().toISOString();
  return {
    id: 0,
    username: (username || SUPABASE_ADMIN_EMAIL).trim() || SUPABASE_ADMIN_EMAIL,
    displayName: 'Administrador Principal',
    isOwner: true,
    isActive: true,
    permLinea: true,
    permChat: true,
    permFlujos: true,
    permConfig: true,
    createdAt: now,
    updatedAt: now,
  };
}

// ============================================================================
// MODO EMPRESA AUTH API
// ============================================================================

export async function fetchEmpresaAuthStatus(token: string | null): Promise<{
  configured: boolean;
  authenticated: boolean;
  user: EmpresaOperatorProfile | null;
  token?: string;
}> {
  if (isEmpresaFirestoreMode) {
    const fsStatus = await fsGetEmpresaAuthStatus();
    if (fsStatus.authenticated && fsStatus.user) {
      return fsStatus;
    }
    if (isSupabaseConfigured) {
      const session = await getVerifiedSupabaseAdminSession();
      if (session && (!token || token === session.access_token)) {
        return {
          configured: true,
          authenticated: true,
          user: buildSupabaseEmpresaOwnerProfile(session.user.email || SUPABASE_ADMIN_EMAIL),
          token: session.access_token,
        };
      }
    }
    return fsStatus;
  }
  return apiJson('/api/empresa-chat/auth/status', { token });
}

export async function loginEmpresaWithGoogle(): Promise<{
  ok: boolean;
  token: string;
  user: EmpresaOperatorProfile;
}> {
  return fsSignInEmpresaGoogle();
}

export async function setupPrimaryEmpresaAccount(input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<{ ok: boolean; token: string; user: EmpresaOperatorProfile }> {
  if (isEmpresaFirestoreMode) {
    return fsSignInEmpresaGoogle();
  }
  return apiJson('/api/empresa-chat/auth/setup', {
    method: 'POST',
    body: input,
  });
}

export async function loginEmpresaAccount(input: {
  username: string;
  password: string;
}): Promise<{ ok: boolean; token: string; user: EmpresaOperatorProfile }> {
  if (isEmpresaFirestoreMode) {
    if (isSupabaseConfigured) {
      const result = await signInSupabasePanelAccount(input.username, input.password);
      if (!result.ok) {
        throw new Error(result.error);
      }
      return {
        ok: true,
        token: result.session.access_token,
        user: buildSupabaseEmpresaOwnerProfile(result.user.email || input.username),
      };
    }
    throw new Error(
      'En este dominio, ingresa utilizando el botón «Continuar con Google autorizado».'
    );
  }
  return apiJson('/api/empresa-chat/auth/login', {
    method: 'POST',
    body: input,
  });
}

export async function logoutEmpresaAccount(token: string | null): Promise<void> {
  if (isEmpresaFirestoreMode) {
    await fsSignOutEmpresaGoogle();
    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      await client?.auth.signOut().catch(() => undefined);
    }
    return;
  }
  await apiJson('/api/empresa-chat/auth/logout', {
    method: 'POST',
    token,
  }).catch(() => undefined);
}

export async function openEmpresaEventSource(token: string): Promise<EventSource> {
  if (isEmpresaFirestoreMode) {
    return fsOpenEmpresaEventSource();
  }
  const { ticket } = await apiJson<{ ticket: string }>('/api/empresa-chat/events-ticket', {
    method: 'POST',
    token,
  });
  return new EventSource(
    resolveApiUrl(`/api/empresa-chat/events?ticket=${encodeURIComponent(ticket)}`)
  );
}

// ============================================================================
// MODO EMPRESA PANEL APIs
// ============================================================================

export async function fetchEmpresaLineData(token: string): Promise<{
  config: PublicChatConfig;
  stats: EmpresaLineStats;
}> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaLineData();
  }
  return apiJson('/api/empresa-chat/line', { token });
}

export async function saveEmpresaLineData(
  token: string,
  input: {
    isChatOnline: boolean;
    whatsappPhone: string;
    whatsappMessage: string;
    welcomeTitle: string;
    welcomeSubtitle: string;
  }
): Promise<{ config: PublicChatConfig; stats: EmpresaLineStats }> {
  if (isEmpresaFirestoreMode) {
    return fsSaveEmpresaLineData(input);
  }
  return apiJson('/api/empresa-chat/line', {
    method: 'PUT',
    token,
    body: input,
  });
}

export async function fetchEmpresaSessions(token: string): Promise<EmpresaChatSessionDTO[]> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaSessions();
  }
  const res = await apiJson<{ sessions: EmpresaChatSessionDTO[] }>('/api/empresa-chat/sessions', {
    token,
  });
  return res.sessions;
}

export async function fetchEmpresaSessionMessages(
  token: string,
  sessionId: string
): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaSessionMessages(sessionId);
  }
  return apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
    token,
  });
}

export async function sendEmpresaReply(
  token: string,
  sessionId: string,
  text: string
): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO }> {
  if (isEmpresaFirestoreMode) {
    return fsSendEmpresaReply(sessionId, text);
  }
  return apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/reply`, {
    method: 'POST',
    token,
    body: { text },
  });
}

export async function markEmpresaSessionRead(token: string, sessionId: string): Promise<void> {
  if (isEmpresaFirestoreMode) {
    await fsMarkEmpresaSessionRead(sessionId);
    return;
  }
  await apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/read`, {
    method: 'POST',
    token,
  });
}

export async function updateEmpresaSessionStatus(
  token: string,
  sessionId: string,
  status: ChatSessionStatus
): Promise<{ session: EmpresaChatSessionDTO }> {
  if (isEmpresaFirestoreMode) {
    return fsUpdateEmpresaSessionStatus(sessionId, status);
  }
  return apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/status`, {
    method: 'PATCH',
    token,
    body: { status },
  });
}

export async function deleteEmpresaSession(token: string, sessionId: string): Promise<void> {
  if (isEmpresaFirestoreMode) {
    await fsDeleteEmpresaSession(sessionId);
    return;
  }
  await apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function saveEmpresaSessionContact(
  token: string,
  sessionId: string,
  contact: VisitorContactInfo
): Promise<{ session: EmpresaChatSessionDTO }> {
  if (isEmpresaFirestoreMode) {
    return fsSaveEmpresaSessionContact(sessionId, contact);
  }
  return apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/contact`, {
    method: 'PUT',
    token,
    body: contact,
  });
}

export async function addEmpresaInternalNote(
  token: string,
  sessionId: string,
  text: string
): Promise<{ session: EmpresaChatSessionDTO; note: InternalChatNote }> {
  if (isEmpresaFirestoreMode) {
    return fsAddEmpresaInternalNote(sessionId, text);
  }
  return apiJson(`/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/notes`, {
    method: 'POST',
    token,
    body: { text },
  });
}

export async function deleteEmpresaInternalNote(
  token: string,
  sessionId: string,
  noteId: string
): Promise<{ session: EmpresaChatSessionDTO }> {
  if (isEmpresaFirestoreMode) {
    return fsDeleteEmpresaInternalNote(sessionId, noteId);
  }
  return apiJson(
    `/api/empresa-chat/sessions/${encodeURIComponent(sessionId)}/notes/${encodeURIComponent(noteId)}`,
    {
      method: 'DELETE',
      token,
    }
  );
}

export async function fetchEmpresaShortcuts(token: string): Promise<ChatQuickShortcut[]> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaShortcuts();
  }
  const res = await apiJson<{ shortcuts: ChatQuickShortcut[] }>('/api/empresa-chat/shortcuts', {
    token,
  });
  return res.shortcuts;
}

export async function saveEmpresaShortcuts(
  token: string,
  shortcuts: ChatQuickShortcut[]
): Promise<ChatQuickShortcut[]> {
  if (isEmpresaFirestoreMode) {
    return fsSaveEmpresaShortcuts(shortcuts);
  }
  const res = await apiJson<{ shortcuts: ChatQuickShortcut[] }>('/api/empresa-chat/shortcuts', {
    method: 'PUT',
    token,
    body: { shortcuts },
  });
  return res.shortcuts;
}

export async function fetchEmpresaFlowsCatalog(token: string): Promise<{
  flows: SavedChatFlow[];
  whatsappPhone: string;
  whatsappMessage: string;
}> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaFlowsCatalog();
  }
  return apiJson('/api/empresa-chat/flows', { token });
}

export async function saveEmpresaFlowsCatalog(
  token: string,
  flows: SavedChatFlow[]
): Promise<{ flows: SavedChatFlow[] }> {
  if (isEmpresaFirestoreMode) {
    return fsSaveEmpresaFlowsCatalog(flows);
  }
  return apiJson('/api/empresa-chat/flows', {
    method: 'PUT',
    token,
    body: { flows },
  });
}

export async function fetchEmpresaFlow(token: string): Promise<{
  flowEnabled: boolean;
  flow: ChatFlowDefinition;
  whatsappPhone: string;
  whatsappMessage: string;
}> {
  if (isEmpresaFirestoreMode) {
    return fsFetchEmpresaFlow();
  }
  return apiJson('/api/empresa-chat/flow', { token });
}

export async function saveEmpresaFlow(
  token: string,
  input: { flowEnabled: boolean; flow: ChatFlowDefinition }
): Promise<{ flowEnabled: boolean; flow: ChatFlowDefinition }> {
  if (isEmpresaFirestoreMode) {
    return fsSaveEmpresaFlow(input);
  }
  return apiJson('/api/empresa-chat/flow', {
    method: 'PUT',
    token,
    body: input,
  });
}

export async function fetchEmpresaUsers(token: string): Promise<EmpresaOperatorProfile[]> {
  if (isEmpresaFirestoreMode) {
    return [buildFirebaseEmpresaOwnerProfile(auth.currentUser)];
  }
  const res = await apiJson<{ users: EmpresaOperatorProfile[] }>('/api/empresa-chat/users', {
    token,
  });
  return res.users;
}

export async function createEmpresaUser(
  token: string,
  input: {
    username: string;
    displayName: string;
    password: string;
  } & EmpresaPermissions
): Promise<EmpresaOperatorProfile> {
  if (isEmpresaFirestoreMode) {
    throw new Error(
      'En modo nube directo (Firebase) el acceso está protegido por la cuenta Google principal. Crear operadores adicionales con usuario y contraseña requiere vincular un servidor Express externo.'
    );
  }
  const res = await apiJson<{ user: EmpresaOperatorProfile }>('/api/empresa-chat/users', {
    method: 'POST',
    token,
    body: input,
  });
  return res.user;
}

export async function updateEmpresaUser(
  token: string,
  id: number,
  input: {
    displayName?: string;
    isActive?: boolean;
    password?: string;
  } & Partial<EmpresaPermissions>
): Promise<EmpresaOperatorProfile> {
  if (isEmpresaFirestoreMode) {
    throw new Error(
      'Los permisos de operadores adicionales solo pueden editarse cuando hay un servidor Express vinculado.'
    );
  }
  const res = await apiJson<{ user: EmpresaOperatorProfile }>(
    `/api/empresa-chat/users/${id}`,
    {
      method: 'PATCH',
      token,
      body: input,
    }
  );
  return res.user;
}

export async function deleteEmpresaUser(token: string, id: number): Promise<void> {
  if (isEmpresaFirestoreMode) {
    throw new Error(
      'No es posible eliminar la cuenta administradora principal en modo nube directo.'
    );
  }
  await apiJson(`/api/empresa-chat/users/${id}`, {
    method: 'DELETE',
    token,
  });
}
