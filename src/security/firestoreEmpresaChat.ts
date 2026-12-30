import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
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
  googleProvider,
  handleFirestoreError,
  isFirebaseAdminUser,
  OperationType,
  PRIMARY_ADMIN_EMAIL,
} from './firebase';
import {
  DEFAULT_CHAT_FLOW,
  DEFAULT_CHAT_SHORTCUTS,
  EMPTY_VISITOR_CONTACT,
  type ChatFlowDefinition,
  type ChatFlowNode,
  type ChatFlowOption,
  type ChatFlowOptionAction,
  type ChatMessageSender,
  type ChatQuickShortcut,
  type ChatSessionStatus,
  type EmpresaChatMessageDTO,
  type EmpresaChatSessionDTO,
  type EmpresaLineStats,
  type EmpresaOperatorProfile,
  type InternalChatNote,
  type PublicChatConfig,
  type SavedChatFlow,
  type VisitorContactInfo,
} from '../types/empresaChat';

const CHAT_SESSIONS_COLLECTION = 'chat_sessions';
const CHAT_MESSAGES_SUBCOLLECTION = 'messages';
const EMPRESA_SETTINGS_COLLECTION = 'empresa_chat_settings';
const EMPRESA_SETTINGS_PUBLIC_DOC = 'public';
const EMPRESA_FLOWS_COLLECTION = 'empresa_chat_flows';
const EMPRESA_SHORTCUTS_COLLECTION = 'empresa_chat_shortcuts';
const CHAT_SESSIONS_PRIVATE_COLLECTION = 'chat_sessions_private';
const CHAT_NOTES_SUBCOLLECTION = 'notes';

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{20,64}$/;
const DOC_ID_CLEAN_REGEX = /[^a-zA-Z0-9_-]+/g;

export const DEFAULT_PUBLIC_CHAT_CONFIG: PublicChatConfig = {
  isChatOnline: true,
  whatsappPhone: '573169008561',
  whatsappMessage: 'Hola Fundación ULEP, me gustaría recibir información.',
  welcomeTitle: 'Chat en línea',
  welcomeSubtitle: 'Fundación ULEP',
  flowEnabled: true,
  flow: DEFAULT_CHAT_FLOW,
  updatedAt: new Date(0).toISOString(),
};

function clampSingleLine(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampMultiline(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function clampCount(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(10000, Math.floor(num));
}

function isValidChatSessionId(sessionId: string): boolean {
  return SESSION_ID_REGEX.test(sessionId);
}

function randomToken(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateChatSessionId(): string {
  return `chat_${randomToken(24)}`;
}

function sanitizeDocId(raw: unknown, prefix: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(DOC_ID_CLEAN_REGEX, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${prefix}_${Date.now()}_${randomToken(6)}`;
}

function hashDocIdToNumber(docId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < docId.length; i += 1) {
    hash ^= docId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 0) % 2147483640;
  return positive + 1;
}

function parseTimestamp(value: unknown): { iso: string; ms: number } {
  if (value instanceof Timestamp) {
    return { iso: value.toDate().toISOString(), ms: value.toMillis() };
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    return { iso: d.toISOString(), ms: d.getTime() };
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return { iso: value, ms: parsed };
    }
  }
  const now = Date.now();
  return { iso: new Date(now).toISOString(), ms: now };
}

function sanitizeFlowOption(raw: unknown, idx: number): ChatFlowOption {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const actionRaw = String(obj.action ?? 'next');
  const action: ChatFlowOptionAction =
    actionRaw === 'handoff' || actionRaw === 'whatsapp' ? actionRaw : 'next';
  const nextNodeId =
    action === 'next' ? clampSingleLine(obj.nextNodeId ?? '', 80) : '';
  const result: ChatFlowOption = {
    id: sanitizeDocId(obj.id, `opt_${idx + 1}`).slice(0, 80),
    label: clampSingleLine(obj.label || `Opción ${idx + 1}`, 120) || `Opción ${idx + 1}`,
    action,
  };
  if (nextNodeId) {
    result.nextNodeId = nextNodeId;
  }
  return result;
}

function sanitizeFlowNodes(rawNodes: unknown): ChatFlowNode[] {
  if (!Array.isArray(rawNodes)) return DEFAULT_CHAT_FLOW.nodes;
  const cleaned = rawNodes
    .slice(0, 40)
    .map((item, idx): ChatFlowNode => {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const optionsRaw = Array.isArray(obj.options) ? obj.options.slice(0, 12) : [];
      const posRaw =
        obj.position && typeof obj.position === 'object'
          ? (obj.position as Record<string, unknown>)
          : null;
      const x = posRaw && Number.isFinite(Number(posRaw.x)) ? Math.round(Number(posRaw.x)) : 48 + idx * 60;
      const y = posRaw && Number.isFinite(Number(posRaw.y)) ? Math.round(Number(posRaw.y)) : 80 + idx * 40;
      return {
        id: sanitizeDocId(obj.id, `node_${idx + 1}`).slice(0, 80),
        title: clampSingleLine(obj.title || `Paso ${idx + 1}`, 120) || `Paso ${idx + 1}`,
        message: clampMultiline(obj.message || 'Selecciona una opción:', 1000) || 'Selecciona una opción:',
        options: optionsRaw.map((opt, oIdx) => sanitizeFlowOption(opt, oIdx)),
        position: { x, y },
      };
    });
  return cleaned.length > 0 ? cleaned : DEFAULT_CHAT_FLOW.nodes;
}

function sanitizeFlowDefinition(raw: Partial<ChatFlowDefinition> | undefined): ChatFlowDefinition {
  const nodes = sanitizeFlowNodes(raw?.nodes);
  const candidateStart = clampSingleLine(raw?.startNodeId ?? '', 80);
  const startNodeId = nodes.some((n) => n.id === candidateStart)
    ? candidateStart
    : nodes[0]?.id || DEFAULT_CHAT_FLOW.startNodeId;
  return { startNodeId, nodes };
}

function mapDocToPublicConfig(data: Record<string, unknown> | undefined): PublicChatConfig {
  if (!data) return { ...DEFAULT_PUBLIC_CHAT_CONFIG };
  const flow = sanitizeFlowDefinition({
    startNodeId: typeof data.flowStartNodeId === 'string' ? data.flowStartNodeId : undefined,
    nodes: Array.isArray(data.flowNodes) ? (data.flowNodes as ChatFlowNode[]) : undefined,
  });
  const updated = parseTimestamp(data.updatedAt);
  return {
    isChatOnline: typeof data.isChatOnline === 'boolean' ? data.isChatOnline : true,
    whatsappPhone:
      clampSingleLine(data.whatsappPhone, 30) || DEFAULT_PUBLIC_CHAT_CONFIG.whatsappPhone,
    whatsappMessage:
      clampMultiline(data.whatsappMessage, 500) || DEFAULT_PUBLIC_CHAT_CONFIG.whatsappMessage,
    welcomeTitle:
      clampSingleLine(data.welcomeTitle, 120) || DEFAULT_PUBLIC_CHAT_CONFIG.welcomeTitle,
    welcomeSubtitle:
      clampSingleLine(data.welcomeSubtitle, 160) || DEFAULT_PUBLIC_CHAT_CONFIG.welcomeSubtitle,
    flowEnabled: typeof data.flowEnabled === 'boolean' ? data.flowEnabled : true,
    flow,
    updatedAt: updated.iso,
  };
}

function mapDocToContact(data: Record<string, unknown> | undefined): VisitorContactInfo {
  if (!data) return { ...EMPTY_VISITOR_CONTACT };
  return {
    fullName: clampSingleLine(data.fullName ?? '', 140),
    documentId: clampSingleLine(data.documentId ?? '', 40),
    phone: clampSingleLine(data.phone ?? '', 40),
    email: clampSingleLine(data.email ?? '', 160),
    city: clampSingleLine(data.city ?? '', 80),
    personType: clampSingleLine(data.personType ?? 'Persona', 40) || 'Persona',
    observations: clampMultiline(data.observations ?? '', 1000),
  };
}

function mapDocToNote(id: string, data: Record<string, unknown>): InternalChatNote & { createdAtMs: number } {
  const created = parseTimestamp(data.createdAt);
  return {
    id: String(data.id ?? id),
    authorName: clampSingleLine(data.authorName ?? 'Equipo ULEP', 100) || 'Equipo ULEP',
    authorUsername: clampSingleLine(data.authorUsername ?? PRIMARY_ADMIN_EMAIL, 160),
    text: clampMultiline(data.text ?? '', 1000),
    createdAt: created.iso,
    createdAtMs: created.ms,
  };
}

function mapDocToSessionDTO(
  id: string,
  data: Record<string, unknown>,
  extras?: { contact?: VisitorContactInfo; internalNotes?: InternalChatNote[] }
): EmpresaChatSessionDTO & { updatedAtMs: number } {
  const created = parseTimestamp(data.createdAt);
  const updated = parseTimestamp(data.updatedAt ?? data.createdAt);
  const status: ChatSessionStatus = data.status === 'CLOSED' ? 'CLOSED' : 'OPEN';
  const lastMessageSender: ChatMessageSender =
    data.lastMessageSender === 'company' ? 'company' : 'visitor';

  const dto: EmpresaChatSessionDTO & { updatedAtMs: number } = {
    sessionId: String(data.sessionId ?? id),
    visitorName: clampSingleLine(data.visitorName ?? 'Visitante', 100) || 'Visitante',
    topic: clampSingleLine(data.topic ?? 'Información general', 80) || 'Información general',
    status,
    lastMessageText: clampSingleLine(data.lastMessageText ?? '', 500),
    lastMessageSender,
    unreadByCompany: clampCount(data.unreadByCompany),
    unreadByVisitor: clampCount(data.unreadByVisitor),
    createdAt: created.iso,
    updatedAt: updated.iso,
    updatedAtMs: updated.ms,
  };

  if (extras?.contact) {
    dto.contact = extras.contact;
  }
  if (extras?.internalNotes) {
    dto.internalNotes = extras.internalNotes;
  }
  return dto;
}

function stripSessionSortMeta(session: EmpresaChatSessionDTO & { updatedAtMs?: number }): EmpresaChatSessionDTO {
  const { updatedAtMs: _ignore, ...dto } = session;
  return dto;
}

function mapDocToMessageDTO(
  id: string,
  data: Record<string, unknown>
): EmpresaChatMessageDTO & { createdAtMs: number } {
  const created = parseTimestamp(data.createdAt);
  const sender: ChatMessageSender = data.sender === 'company' ? 'company' : 'visitor';
  return {
    id: hashDocIdToNumber(id),
    sessionId: String(data.sessionId ?? ''),
    sender,
    senderName:
      clampSingleLine(data.senderName ?? (sender === 'company' ? 'Fundación ULEP' : 'Visitante'), 100) ||
      (sender === 'company' ? 'Fundación ULEP' : 'Visitante'),
    text: clampMultiline(data.text ?? '', 1000),
    createdAt: created.iso,
    createdAtMs: created.ms,
  };
}

function stripMessageSortMeta(msg: EmpresaChatMessageDTO & { createdAtMs?: number }): EmpresaChatMessageDTO {
  const { createdAtMs: _ignore, ...dto } = msg;
  return dto;
}

function requireFirebaseAdmin(): User {
  const user = auth.currentUser;
  if (!user || !isFirebaseAdminUser(user)) {
    throw new Error(
      `Debes iniciar sesión con la cuenta autorizada (${PRIMARY_ADMIN_EMAIL}) para usar Modo Empresa.`
    );
  }
  return user;
}

export function buildFirebaseEmpresaOwnerProfile(user?: User | null): EmpresaOperatorProfile {
  const now = new Date().toISOString();
  return {
    id: 0,
    username: (user?.email || PRIMARY_ADMIN_EMAIL).trim(),
    displayName: (user?.displayName || 'Administrador Principal').trim(),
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
// REAL-TIME FIRESTORE ADAPTER COMPATIBLE WITH EventSource CONSUMERS
// ============================================================================

class FirestoreEventSourceAdapter extends EventTarget {
  private unsubscribers: Unsubscribe[] = [];
  private closed = false;

  addUnsubscriber(unsub: Unsubscribe): void {
    if (this.closed) {
      unsub();
      return;
    }
    this.unsubscribers.push(unsub);
  }

  emitJson(eventName: string, payload: unknown): void {
    if (this.closed) return;
    this.dispatchEvent(
      new MessageEvent(eventName, {
        data: JSON.stringify(payload),
      })
    );
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const list = this.unsubscribers;
    this.unsubscribers = [];
    for (const unsub of list) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

// ============================================================================
// AUTHENTICATION (FIREBASE GOOGLE AUTH)
// ============================================================================

export async function fsGetEmpresaAuthStatus(): Promise<{
  configured: boolean;
  authenticated: boolean;
  user: EmpresaOperatorProfile | null;
  token?: string;
}> {
  try {
    await auth.authStateReady();
  } catch {
    // Proceed with current state
  }
  const current = auth.currentUser;
  if (current && isFirebaseAdminUser(current)) {
    return {
      configured: true,
      authenticated: true,
      user: buildFirebaseEmpresaOwnerProfile(current),
      token: `firebase:${current.uid}`,
    };
  }
  return {
    configured: true,
    authenticated: false,
    user: null,
  };
}

export async function fsSignInEmpresaGoogle(): Promise<{
  ok: boolean;
  token: string;
  user: EmpresaOperatorProfile;
}> {
  let resultUser: User;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    resultUser = result.user;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Se cerró la ventana de inicio de sesión antes de completar el acceso.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'El navegador bloqueó la ventana de Google. Permite ventanas emergentes e intenta nuevamente.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Este dominio aún no está autorizado en Firebase Authentication (Authorized domains).'
      );
    }
    throw new Error('No se pudo completar el inicio de sesión con Google.');
  }

  if (!isFirebaseAdminUser(resultUser)) {
    await signOut(auth).catch(() => undefined);
    throw new Error(
      `Acceso restringido. Solo la cuenta institucional ${PRIMARY_ADMIN_EMAIL} puede ingresar a Modo Empresa.`
    );
  }

  return {
    ok: true,
    token: `firebase:${resultUser.uid}`,
    user: buildFirebaseEmpresaOwnerProfile(resultUser),
  };
}

export async function fsSignOutEmpresaGoogle(): Promise<void> {
  await signOut(auth).catch(() => undefined);
}

// ============================================================================
// PUBLIC VISITOR API (FIRESTORE)
// ============================================================================

export async function fsFetchPublicChatConfig(): Promise<PublicChatConfig> {
  const path = `${EMPRESA_SETTINGS_COLLECTION}/${EMPRESA_SETTINGS_PUBLIC_DOC}`;
  try {
    const snap = await getDoc(doc(db, EMPRESA_SETTINGS_COLLECTION, EMPRESA_SETTINGS_PUBLIC_DOC));
    if (!snap.exists()) {
      return { ...DEFAULT_PUBLIC_CHAT_CONFIG };
    }
    return mapDocToPublicConfig(snap.data() as Record<string, unknown>);
  } catch (error) {
    // Gracefully fallback to institutional defaults if config hasn't been initialized yet
    console.warn(`Unable to read ${path}, using defaults:`, error);
    return { ...DEFAULT_PUBLIC_CHAT_CONFIG };
  }
}

export async function fsCreatePublicChatSession(input: {
  visitorName: string;
  topic: string;
  firstMessage: string;
  flowSummary?: string;
}): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  const visitorName = clampSingleLine(input.visitorName, 100);
  const topic = clampSingleLine(input.topic, 80) || 'Información general';
  const rawMessage = clampMultiline(input.firstMessage, 1000);
  const flowSummary = clampMultiline(input.flowSummary ?? '', 350);

  if (!visitorName) {
    throw new Error('Por favor ingresa tu nombre para iniciar el chat.');
  }
  if (!rawMessage) {
    throw new Error('Por favor escribe tu mensaje inicial.');
  }

  const combinedText = flowSummary
    ? clampMultiline(`[Ruta seleccionada: ${flowSummary}]\n${rawMessage}`, 1000)
    : rawMessage;

  const sessionId = generateChatSessionId();
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  const messagesPath = `${sessionPath}/${CHAT_MESSAGES_SUBCOLLECTION}`;
  const nowIso = new Date().toISOString();

  try {
    await setDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      sessionId,
      visitorName,
      topic,
      status: 'OPEN' as ChatSessionStatus,
      lastMessageText: clampSingleLine(rawMessage, 500),
      lastMessageSender: 'visitor',
      unreadByCompany: 1,
      unreadByVisitor: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sessionPath);
  }

  const msgRef = doc(collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION));
  try {
    await setDoc(msgRef, {
      sessionId,
      sender: 'visitor',
      senderName: visitorName,
      text: combinedText,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, messagesPath);
  }

  const session: EmpresaChatSessionDTO = {
    sessionId,
    visitorName,
    topic,
    status: 'OPEN',
    lastMessageText: clampSingleLine(rawMessage, 500),
    lastMessageSender: 'visitor',
    unreadByCompany: 1,
    unreadByVisitor: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const firstMsg: EmpresaChatMessageDTO = {
    id: hashDocIdToNumber(msgRef.id),
    sessionId,
    sender: 'visitor',
    senderName: visitorName,
    text: combinedText,
    createdAt: nowIso,
  };

  return { session, messages: [firstMsg] };
}

export async function fsFetchPublicChatSession(
  sessionId: string
): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  const messagesPath = `${sessionPath}/${CHAT_MESSAGES_SUBCOLLECTION}`;

  let sessionSnap;
  try {
    sessionSnap = await getDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sessionPath);
  }

  if (!sessionSnap.exists()) {
    throw new Error('Esta conversación ya no está disponible.');
  }

  let msgSnaps;
  try {
    msgSnaps = await getDocs(
      query(
        collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
        where('sessionId', '==', sessionId),
        limit(200)
      )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, messagesPath);
  }

  const session = stripSessionSortMeta(
    mapDocToSessionDTO(sessionSnap.id, sessionSnap.data() as Record<string, unknown>)
  );
  const messages = msgSnaps.docs
    .map((d) => mapDocToMessageDTO(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.createdAtMs - b.createdAtMs)
    .map(stripMessageSortMeta);

  return { session, messages };
}

export async function fsSendPublicVisitorMessage(
  sessionId: string,
  input: { visitorName?: string; text: string }
): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO }> {
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const text = clampMultiline(input.text, 1000);
  if (!text) {
    throw new Error('Escribe un mensaje antes de enviarlo.');
  }

  const sessionRef = doc(db, CHAT_SESSIONS_COLLECTION, sessionId);
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) {
    throw new Error('La conversación fue eliminada.');
  }

  const currentData = sessionSnap.data() as Record<string, unknown>;
  if (currentData.status === 'CLOSED') {
    throw new Error('Esta conversación fue cerrada. Inicia una nueva conversación si necesitas ayuda.');
  }

  const visitorName =
    clampSingleLine(input.visitorName || currentData.visitorName || 'Visitante', 100) || 'Visitante';
  const nextUnreadByCompany = clampCount(Number(currentData.unreadByCompany ?? 0) + 1);
  const msgRef = doc(collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION));

  try {
    await setDoc(msgRef, {
      sessionId,
      sender: 'visitor',
      senderName: visitorName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `${CHAT_SESSIONS_COLLECTION}/${sessionId}/${CHAT_MESSAGES_SUBCOLLECTION}`
    );
  }

  try {
    await updateDoc(sessionRef, {
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'visitor',
      unreadByCompany: nextUnreadByCompany,
      unreadByVisitor: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_SESSIONS_COLLECTION}/${sessionId}`);
  }

  const nowIso = new Date().toISOString();
  const baseSession = stripSessionSortMeta(mapDocToSessionDTO(sessionSnap.id, currentData));
  const updatedSession: EmpresaChatSessionDTO = {
    ...baseSession,
    lastMessageText: clampSingleLine(text, 500),
    lastMessageSender: 'visitor',
    unreadByCompany: nextUnreadByCompany,
    unreadByVisitor: 0,
    updatedAt: nowIso,
  };

  const message: EmpresaChatMessageDTO = {
    id: hashDocIdToNumber(msgRef.id),
    sessionId,
    sender: 'visitor',
    senderName: visitorName,
    text,
    createdAt: nowIso,
  };

  return { session: updatedSession, message };
}

export async function fsMarkPublicSessionRead(sessionId: string): Promise<void> {
  if (!isValidChatSessionId(sessionId)) return;
  try {
    const sessionRef = doc(db, CHAT_SESSIONS_COLLECTION, sessionId);
    const snap = await getDoc(sessionRef);
    if (!snap.exists()) return;
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== 'OPEN' || Number(data.unreadByVisitor ?? 0) === 0) return;
    await updateDoc(sessionRef, {
      unreadByVisitor: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export function fsCreatePublicChatEventSource(sessionId: string | null): EventSource {
  const adapter = new FirestoreEventSourceAdapter();

  const settingsUnsub = onSnapshot(
    doc(db, EMPRESA_SETTINGS_COLLECTION, EMPRESA_SETTINGS_PUBLIC_DOC),
    (snap) => {
      const cfg = snap.exists()
        ? mapDocToPublicConfig(snap.data() as Record<string, unknown>)
        : { ...DEFAULT_PUBLIC_CHAT_CONFIG };
      adapter.emitJson('config_updated', cfg);
    },
    () => {
      // Non-fatal: keep defaults
    }
  );
  adapter.addUnsubscriber(settingsUnsub);

  if (sessionId && isValidChatSessionId(sessionId)) {
    let latestSession: EmpresaChatSessionDTO | undefined;
    let sawSession = false;

    const sessionUnsub = onSnapshot(
      doc(db, CHAT_SESSIONS_COLLECTION, sessionId),
      (snap) => {
        if (!snap.exists()) {
          if (sawSession) {
            adapter.emitJson('session_deleted', { sessionId });
          }
          return;
        }
        sawSession = true;
        latestSession = stripSessionSortMeta(
          mapDocToSessionDTO(snap.id, snap.data() as Record<string, unknown>)
        );
        adapter.emitJson('session_updated', { session: latestSession });
      },
      () => {
        // Ignore transient disconnect errors
      }
    );
    adapter.addUnsubscriber(sessionUnsub);

    const seenMessageIds = new Set<string>();
    let messagesInitialized = false;
    const messagesQuery = query(
      collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
      where('sessionId', '==', sessionId),
      limit(200)
    );
    const messagesUnsub = onSnapshot(
      messagesQuery,
      (snapshot) => {
        if (!messagesInitialized) {
          messagesInitialized = true;
          snapshot.docs.forEach((d) => seenMessageIds.add(d.id));
          return;
        }
        const added = snapshot
          .docChanges()
          .filter((ch) => ch.type === 'added' && !seenMessageIds.has(ch.doc.id))
          .map((ch) => {
            seenMessageIds.add(ch.doc.id);
            return mapDocToMessageDTO(ch.doc.id, ch.doc.data() as Record<string, unknown>);
          })
          .sort((a, b) => a.createdAtMs - b.createdAtMs);

        for (const msg of added) {
          adapter.emitJson('message_created', {
            session: latestSession,
            message: stripMessageSortMeta(msg),
          });
        }
      },
      () => {
        // Ignore transient disconnect errors
      }
    );
    adapter.addUnsubscriber(messagesUnsub);
  }

  return adapter as unknown as EventSource;
}

// ============================================================================
// MODO EMPRESA ADMIN PANEL APIs (FIRESTORE)
// ============================================================================

async function computeLineStatsFromFirestore(): Promise<EmpresaLineStats> {
  const snap = await getDocs(query(collection(db, CHAT_SESSIONS_COLLECTION), limit(200)));
  let openSessions = 0;
  let totalUnread = 0;
  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (data.status !== 'CLOSED') openSessions += 1;
    totalUnread += clampCount(data.unreadByCompany);
  }
  return {
    totalSessions: snap.size,
    openSessions,
    totalUnread,
  };
}

async function writePublicSettingsDoc(
  adminUid: string,
  next: {
    isChatOnline: boolean;
    whatsappPhone: string;
    whatsappMessage: string;
    welcomeTitle: string;
    welcomeSubtitle: string;
    flowEnabled: boolean;
    flow: ChatFlowDefinition;
  }
): Promise<PublicChatConfig> {
  const sanitizedFlow = sanitizeFlowDefinition(next.flow);
  const payload = {
    isChatOnline: Boolean(next.isChatOnline),
    whatsappPhone:
      clampSingleLine(next.whatsappPhone, 30) || DEFAULT_PUBLIC_CHAT_CONFIG.whatsappPhone,
    whatsappMessage:
      clampMultiline(next.whatsappMessage, 500) || DEFAULT_PUBLIC_CHAT_CONFIG.whatsappMessage,
    welcomeTitle:
      clampSingleLine(next.welcomeTitle, 120) || DEFAULT_PUBLIC_CHAT_CONFIG.welcomeTitle,
    welcomeSubtitle: clampSingleLine(next.welcomeSubtitle, 160),
    flowEnabled: Boolean(next.flowEnabled),
    flowStartNodeId: sanitizedFlow.startNodeId,
    flowNodes: sanitizedFlow.nodes,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };

  const settingsPath = `${EMPRESA_SETTINGS_COLLECTION}/${EMPRESA_SETTINGS_PUBLIC_DOC}`;
  try {
    await setDoc(doc(db, EMPRESA_SETTINGS_COLLECTION, EMPRESA_SETTINGS_PUBLIC_DOC), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, settingsPath);
  }

  return {
    isChatOnline: payload.isChatOnline,
    whatsappPhone: payload.whatsappPhone,
    whatsappMessage: payload.whatsappMessage,
    welcomeTitle: payload.welcomeTitle,
    welcomeSubtitle: payload.welcomeSubtitle,
    flowEnabled: payload.flowEnabled,
    flow: sanitizedFlow,
    updatedAt: new Date().toISOString(),
  };
}

export async function fsFetchEmpresaLineData(): Promise<{
  config: PublicChatConfig;
  stats: EmpresaLineStats;
}> {
  requireFirebaseAdmin();
  const [config, stats] = await Promise.all([
    fsFetchPublicChatConfig(),
    computeLineStatsFromFirestore(),
  ]);
  return { config, stats };
}

export async function fsSaveEmpresaLineData(input: {
  isChatOnline: boolean;
  whatsappPhone: string;
  whatsappMessage: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
}): Promise<{ config: PublicChatConfig; stats: EmpresaLineStats }> {
  const admin = requireFirebaseAdmin();
  const existing = await fsFetchPublicChatConfig();
  const config = await writePublicSettingsDoc(admin.uid, {
    isChatOnline: input.isChatOnline,
    whatsappPhone: input.whatsappPhone,
    whatsappMessage: input.whatsappMessage,
    welcomeTitle: input.welcomeTitle,
    welcomeSubtitle: input.welcomeSubtitle,
    flowEnabled: existing.flowEnabled,
    flow: existing.flow,
  });
  const stats = await computeLineStatsFromFirestore();
  return { config, stats };
}

export async function fsFetchEmpresaSessions(): Promise<EmpresaChatSessionDTO[]> {
  requireFirebaseAdmin();
  const [sessionsSnap, privateSnap] = await Promise.all([
    getDocs(query(collection(db, CHAT_SESSIONS_COLLECTION), limit(200))),
    getDocs(query(collection(db, CHAT_SESSIONS_PRIVATE_COLLECTION), limit(200))).catch(() => null),
  ]);

  const contactsBySession = new Map<string, VisitorContactInfo>();
  if (privateSnap) {
    for (const d of privateSnap.docs) {
      contactsBySession.set(d.id, mapDocToContact(d.data() as Record<string, unknown>));
    }
  }

  return sessionsSnap.docs
    .map((d) =>
      mapDocToSessionDTO(d.id, d.data() as Record<string, unknown>, {
        contact: contactsBySession.get(d.id),
      })
    )
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .map(stripSessionSortMeta);
}

async function fetchSessionPrivateBundle(sessionId: string): Promise<{
  contact?: VisitorContactInfo;
  internalNotes: InternalChatNote[];
}> {
  const [privateSnap, notesSnap] = await Promise.all([
    getDoc(doc(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId)).catch(() => null),
    getDocs(
      query(
        collection(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId, CHAT_NOTES_SUBCOLLECTION),
        limit(100)
      )
    ).catch(() => null),
  ]);

  const contact =
    privateSnap && privateSnap.exists()
      ? mapDocToContact(privateSnap.data() as Record<string, unknown>)
      : undefined;

  const internalNotes: InternalChatNote[] = notesSnap
    ? notesSnap.docs
        .map((d) => mapDocToNote(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.createdAtMs - b.createdAtMs)
        .map(({ createdAtMs: _ignore, ...note }) => note)
    : [];

  return { contact, internalNotes };
}

export async function fsFetchEmpresaSessionMessages(
  sessionId: string
): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }

  const [sessionSnap, msgSnaps, privateBundle] = await Promise.all([
    getDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId)),
    getDocs(
      query(
        collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
        where('sessionId', '==', sessionId),
        limit(200)
      )
    ),
    fetchSessionPrivateBundle(sessionId),
  ]);

  if (!sessionSnap.exists()) {
    throw new Error('Esta conversación ya no existe.');
  }

  const session = stripSessionSortMeta(
    mapDocToSessionDTO(sessionSnap.id, sessionSnap.data() as Record<string, unknown>, privateBundle)
  );
  const messages = msgSnaps.docs
    .map((d) => mapDocToMessageDTO(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.createdAtMs - b.createdAtMs)
    .map(stripMessageSortMeta);

  return { session, messages };
}

export async function fsSendEmpresaReply(
  sessionId: string,
  textInput: string
): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO }> {
  const admin = requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const text = clampMultiline(textInput, 1000);
  if (!text) {
    throw new Error('Escribe una respuesta antes de enviarla.');
  }

  const sessionRef = doc(db, CHAT_SESSIONS_COLLECTION, sessionId);
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) {
    throw new Error('La conversación no existe.');
  }
  const currentData = sessionSnap.data() as Record<string, unknown>;
  const senderName = clampSingleLine(admin.displayName || 'Fundación ULEP', 100) || 'Fundación ULEP';
  const nextUnreadByVisitor = clampCount(Number(currentData.unreadByVisitor ?? 0) + 1);
  const msgRef = doc(collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION));

  try {
    await setDoc(msgRef, {
      sessionId,
      sender: 'company',
      senderName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `${CHAT_SESSIONS_COLLECTION}/${sessionId}/${CHAT_MESSAGES_SUBCOLLECTION}`
    );
  }

  try {
    await updateDoc(sessionRef, {
      status: 'OPEN' as ChatSessionStatus,
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'company',
      unreadByCompany: 0,
      unreadByVisitor: nextUnreadByVisitor,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_SESSIONS_COLLECTION}/${sessionId}`);
  }

  const nowIso = new Date().toISOString();
  const baseSession = stripSessionSortMeta(mapDocToSessionDTO(sessionSnap.id, currentData));
  const session: EmpresaChatSessionDTO = {
    ...baseSession,
    status: 'OPEN',
    lastMessageText: clampSingleLine(text, 500),
    lastMessageSender: 'company',
    unreadByCompany: 0,
    unreadByVisitor: nextUnreadByVisitor,
    updatedAt: nowIso,
  };

  const message: EmpresaChatMessageDTO = {
    id: hashDocIdToNumber(msgRef.id),
    sessionId,
    sender: 'company',
    senderName,
    text,
    createdAt: nowIso,
  };

  return { session, message };
}

export async function fsMarkEmpresaSessionRead(sessionId: string): Promise<void> {
  requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) return;
  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      unreadByCompany: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_SESSIONS_COLLECTION}/${sessionId}`);
  }
}

export async function fsUpdateEmpresaSessionStatus(
  sessionId: string,
  status: ChatSessionStatus
): Promise<{ session: EmpresaChatSessionDTO }> {
  requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const sessionRef = doc(db, CHAT_SESSIONS_COLLECTION, sessionId);
  try {
    await updateDoc(sessionRef, {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_SESSIONS_COLLECTION}/${sessionId}`);
  }

  const snap = await getDoc(sessionRef);
  if (!snap.exists()) {
    throw new Error('La conversación no existe.');
  }
  const session = stripSessionSortMeta(
    mapDocToSessionDTO(snap.id, snap.data() as Record<string, unknown>)
  );
  return { session };
}

export async function fsDeleteEmpresaSession(sessionId: string): Promise<void> {
  requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }

  const [messagesSnap, notesSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
        limit(400)
      )
    ),
    getDocs(
      query(
        collection(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId, CHAT_NOTES_SUBCOLLECTION),
        limit(100)
      )
    ).catch(() => null),
  ]);

  const refsToDelete = [
    ...messagesSnap.docs.map((d) => d.ref),
    ...(notesSnap ? notesSnap.docs.map((d) => d.ref) : []),
    doc(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId),
    doc(db, CHAT_SESSIONS_COLLECTION, sessionId),
  ];

  // Firestore batch limit is 500 operations
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refsToDelete.slice(i, i + 400)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${CHAT_SESSIONS_COLLECTION}/${sessionId}`);
    }
  }
}

export async function fsSaveEmpresaSessionContact(
  sessionId: string,
  contact: VisitorContactInfo
): Promise<{ session: EmpresaChatSessionDTO }> {
  const admin = requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }

  const sanitizedContact: VisitorContactInfo = {
    fullName: clampSingleLine(contact.fullName, 140),
    documentId: clampSingleLine(contact.documentId, 40),
    phone: clampSingleLine(contact.phone, 40),
    email: clampSingleLine(contact.email, 160),
    city: clampSingleLine(contact.city, 80),
    personType: clampSingleLine(contact.personType || 'Persona', 40) || 'Persona',
    observations: clampMultiline(contact.observations, 1000),
  };

  const privatePath = `${CHAT_SESSIONS_PRIVATE_COLLECTION}/${sessionId}`;
  try {
    await setDoc(doc(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId), {
      sessionId,
      ...sanitizedContact,
      updatedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  const [sessionSnap, privateBundle] = await Promise.all([
    getDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId)),
    fetchSessionPrivateBundle(sessionId),
  ]);
  if (!sessionSnap.exists()) {
    throw new Error('La conversación no existe.');
  }
  const session = stripSessionSortMeta(
    mapDocToSessionDTO(sessionSnap.id, sessionSnap.data() as Record<string, unknown>, {
      contact: sanitizedContact,
      internalNotes: privateBundle.internalNotes,
    })
  );
  return { session };
}

export async function fsAddEmpresaInternalNote(
  sessionId: string,
  textInput: string
): Promise<{ session: EmpresaChatSessionDTO; note: InternalChatNote }> {
  const admin = requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const text = clampMultiline(textInput, 1000);
  if (!text) {
    throw new Error('Escribe el contenido de la nota interna.');
  }

  const noteId = `note_${Date.now()}_${randomToken(6)}`;
  const authorName = clampSingleLine(admin.displayName || 'Administrador Principal', 100);
  const authorUsername = clampSingleLine(admin.email || PRIMARY_ADMIN_EMAIL, 160);
  const notePath = `${CHAT_SESSIONS_PRIVATE_COLLECTION}/${sessionId}/${CHAT_NOTES_SUBCOLLECTION}/${noteId}`;

  try {
    await setDoc(
      doc(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId, CHAT_NOTES_SUBCOLLECTION, noteId),
      {
        id: noteId,
        sessionId,
        authorName,
        authorUsername,
        authorUid: admin.uid,
        text,
        createdAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, notePath);
  }

  const [sessionSnap, privateBundle] = await Promise.all([
    getDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId)),
    fetchSessionPrivateBundle(sessionId),
  ]);
  if (!sessionSnap.exists()) {
    throw new Error('La conversación no existe.');
  }

  const createdNote: InternalChatNote = {
    id: noteId,
    authorName,
    authorUsername,
    text,
    createdAt: new Date().toISOString(),
  };

  const session = stripSessionSortMeta(
    mapDocToSessionDTO(sessionSnap.id, sessionSnap.data() as Record<string, unknown>, privateBundle)
  );
  return { session, note: createdNote };
}

export async function fsDeleteEmpresaInternalNote(
  sessionId: string,
  noteId: string
): Promise<{ session: EmpresaChatSessionDTO }> {
  requireFirebaseAdmin();
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const cleanNoteId = sanitizeDocId(noteId, 'note');
  const notePath = `${CHAT_SESSIONS_PRIVATE_COLLECTION}/${sessionId}/${CHAT_NOTES_SUBCOLLECTION}/${cleanNoteId}`;
  try {
    await deleteDoc(
      doc(db, CHAT_SESSIONS_PRIVATE_COLLECTION, sessionId, CHAT_NOTES_SUBCOLLECTION, cleanNoteId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, notePath);
  }

  const [sessionSnap, privateBundle] = await Promise.all([
    getDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId)),
    fetchSessionPrivateBundle(sessionId),
  ]);
  if (!sessionSnap.exists()) {
    throw new Error('La conversación no existe.');
  }

  const session = stripSessionSortMeta(
    mapDocToSessionDTO(sessionSnap.id, sessionSnap.data() as Record<string, unknown>, privateBundle)
  );
  return { session };
}

export async function fsFetchEmpresaShortcuts(): Promise<ChatQuickShortcut[]> {
  requireFirebaseAdmin();
  const snap = await getDocs(query(collection(db, EMPRESA_SHORTCUTS_COLLECTION), limit(100)));
  if (snap.empty) {
    return DEFAULT_CHAT_SHORTCUTS;
  }

  const items = snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id ?? d.id),
        trigger: clampSingleLine(data.trigger ?? '', 40),
        title: clampSingleLine(data.title ?? '', 80),
        text: clampMultiline(data.text ?? '', 1000),
        sortOrder: Number.isFinite(Number(data.sortOrder)) ? Number(data.sortOrder) : 0,
      };
    })
    .filter((item) => item.trigger && item.text)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ sortOrder: _ignore, ...shortcut }) => shortcut);

  return items.length > 0 ? items : DEFAULT_CHAT_SHORTCUTS;
}

export async function fsSaveEmpresaShortcuts(
  shortcuts: ChatQuickShortcut[]
): Promise<ChatQuickShortcut[]> {
  const admin = requireFirebaseAdmin();
  const sanitized = shortcuts
    .slice(0, 100)
    .map((sc, idx) => {
      const id = sanitizeDocId(sc.id, `sc_${idx + 1}`);
      const triggerRaw = clampSingleLine(sc.trigger, 40).replace(/\s+/g, '');
      const trigger = triggerRaw.startsWith('/') ? triggerRaw : `/${triggerRaw}`;
      return {
        id,
        trigger: trigger.slice(0, 40),
        title: clampSingleLine(sc.title || trigger, 80) || trigger,
        text: clampMultiline(sc.text, 1000),
        sortOrder: idx,
      };
    })
    .filter((sc) => sc.trigger.length >= 1 && sc.text.length >= 1);

  const existingSnap = await getDocs(query(collection(db, EMPRESA_SHORTCUTS_COLLECTION), limit(200)));
  const keepIds = new Set(sanitized.map((sc) => sc.id));
  const batch = writeBatch(db);

  for (const existingDoc of existingSnap.docs) {
    if (!keepIds.has(existingDoc.id)) {
      batch.delete(existingDoc.ref);
    }
  }

  for (const sc of sanitized) {
    batch.set(doc(db, EMPRESA_SHORTCUTS_COLLECTION, sc.id), {
      id: sc.id,
      trigger: sc.trigger,
      title: sc.title,
      text: sc.text,
      sortOrder: sc.sortOrder,
      updatedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, EMPRESA_SHORTCUTS_COLLECTION);
  }

  return sanitized.map(({ sortOrder: _ignore, ...item }) => item);
}

export async function fsFetchEmpresaFlowsCatalog(): Promise<{
  flows: SavedChatFlow[];
  whatsappPhone: string;
  whatsappMessage: string;
}> {
  requireFirebaseAdmin();
  const [flowsSnap, publicCfg] = await Promise.all([
    getDocs(query(collection(db, EMPRESA_FLOWS_COLLECTION), limit(50))),
    fsFetchPublicChatConfig(),
  ]);

  if (flowsSnap.empty) {
    const defaultFlow: SavedChatFlow = {
      id: 'flow_principal',
      name: 'Flujo principal Fundación ULEP',
      description: 'Menú de bienvenida interactivo para orientar visitantes antes de hablar con un asesor.',
      isActive: publicCfg.flowEnabled,
      flow: publicCfg.flow,
      updatedAt: publicCfg.updatedAt || new Date().toISOString(),
    };
    return {
      flows: [defaultFlow],
      whatsappPhone: publicCfg.whatsappPhone,
      whatsappMessage: publicCfg.whatsappMessage,
    };
  }

  const flows = flowsSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      const updated = parseTimestamp(data.updatedAt);
      const flowDef = sanitizeFlowDefinition({
        startNodeId: typeof data.startNodeId === 'string' ? data.startNodeId : undefined,
        nodes: Array.isArray(data.nodes) ? (data.nodes as ChatFlowNode[]) : undefined,
      });
      return {
        id: String(data.id ?? d.id),
        name: clampSingleLine(data.name ?? 'Flujo sin nombre', 120) || 'Flujo sin nombre',
        description: clampSingleLine(data.description ?? '', 300),
        isActive: Boolean(data.isActive),
        flow: flowDef,
        updatedAt: updated.iso,
        updatedAtMs: updated.ms,
      };
    })
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.updatedAtMs - a.updatedAtMs)
    .map(({ updatedAtMs: _ignore, ...item }) => item);

  return {
    flows,
    whatsappPhone: publicCfg.whatsappPhone,
    whatsappMessage: publicCfg.whatsappMessage,
  };
}

export async function fsSaveEmpresaFlowsCatalog(
  flows: SavedChatFlow[]
): Promise<{ flows: SavedChatFlow[] }> {
  const admin = requireFirebaseAdmin();
  const nowIso = new Date().toISOString();
  const sanitized = flows.slice(0, 50).map((item, idx) => {
    const id = sanitizeDocId(item.id, `flow_${idx + 1}`);
    const flowDef = sanitizeFlowDefinition(item.flow);
    return {
      id,
      name: clampSingleLine(item.name || `Flujo ${idx + 1}`, 120) || `Flujo ${idx + 1}`,
      description: clampSingleLine(item.description ?? '', 300),
      isActive: Boolean(item.isActive),
      flow: flowDef,
      updatedAt: nowIso,
    };
  });

  // Ensure at most one active flow
  let seenActive = false;
  for (const item of sanitized) {
    if (item.isActive) {
      if (seenActive) {
        item.isActive = false;
      } else {
        seenActive = true;
      }
    }
  }

  const existingSnap = await getDocs(query(collection(db, EMPRESA_FLOWS_COLLECTION), limit(100)));
  const keepIds = new Set(sanitized.map((f) => f.id));
  const batch = writeBatch(db);

  for (const existingDoc of existingSnap.docs) {
    if (!keepIds.has(existingDoc.id)) {
      batch.delete(existingDoc.ref);
    }
  }

  for (const item of sanitized) {
    batch.set(doc(db, EMPRESA_FLOWS_COLLECTION, item.id), {
      id: item.id,
      name: item.name,
      description: item.description,
      isActive: item.isActive,
      startNodeId: item.flow.startNodeId,
      nodes: item.flow.nodes,
      updatedBy: admin.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, EMPRESA_FLOWS_COLLECTION);
  }

  // Sync active flow to public config so LiveChatWidget reflects changes immediately
  const existingPublic = await fsFetchPublicChatConfig();
  const activeFlow = sanitized.find((f) => f.isActive);
  await writePublicSettingsDoc(admin.uid, {
    isChatOnline: existingPublic.isChatOnline,
    whatsappPhone: existingPublic.whatsappPhone,
    whatsappMessage: existingPublic.whatsappMessage,
    welcomeTitle: existingPublic.welcomeTitle,
    welcomeSubtitle: existingPublic.welcomeSubtitle,
    flowEnabled: Boolean(activeFlow),
    flow: activeFlow ? activeFlow.flow : existingPublic.flow,
  });

  return { flows: sanitized };
}

export async function fsFetchEmpresaFlow(): Promise<{
  flowEnabled: boolean;
  flow: ChatFlowDefinition;
  whatsappPhone: string;
  whatsappMessage: string;
}> {
  requireFirebaseAdmin();
  const cfg = await fsFetchPublicChatConfig();
  return {
    flowEnabled: cfg.flowEnabled,
    flow: cfg.flow,
    whatsappPhone: cfg.whatsappPhone,
    whatsappMessage: cfg.whatsappMessage,
  };
}

export async function fsSaveEmpresaFlow(input: {
  flowEnabled: boolean;
  flow: ChatFlowDefinition;
}): Promise<{ flowEnabled: boolean; flow: ChatFlowDefinition }> {
  const admin = requireFirebaseAdmin();
  const existingPublic = await fsFetchPublicChatConfig();
  const saved = await writePublicSettingsDoc(admin.uid, {
    isChatOnline: existingPublic.isChatOnline,
    whatsappPhone: existingPublic.whatsappPhone,
    whatsappMessage: existingPublic.whatsappMessage,
    welcomeTitle: existingPublic.welcomeTitle,
    welcomeSubtitle: existingPublic.welcomeSubtitle,
    flowEnabled: input.flowEnabled,
    flow: input.flow,
  });
  return { flowEnabled: saved.flowEnabled, flow: saved.flow };
}

export async function fsOpenEmpresaEventSource(): Promise<EventSource> {
  requireFirebaseAdmin();
  const adapter = new FirestoreEventSourceAdapter();

  const settingsUnsub = onSnapshot(
    doc(db, EMPRESA_SETTINGS_COLLECTION, EMPRESA_SETTINGS_PUBLIC_DOC),
    (snap) => {
      if (!snap.exists()) return;
      adapter.emitJson('config_updated', mapDocToPublicConfig(snap.data() as Record<string, unknown>));
    },
    () => {
      // Ignore transient errors
    }
  );
  adapter.addUnsubscriber(settingsUnsub);

  const lastMessageStamp = new Map<string, string>();
  let sessionsInitialized = false;

  const sessionsUnsub = onSnapshot(
    query(collection(db, CHAT_SESSIONS_COLLECTION), limit(150)),
    (snapshot) => {
      if (!sessionsInitialized) {
        sessionsInitialized = true;
        for (const d of snapshot.docs) {
          const mapped = mapDocToSessionDTO(d.id, d.data() as Record<string, unknown>);
          lastMessageStamp.set(d.id, `${mapped.lastMessageSender}|${mapped.lastMessageText}|${mapped.updatedAtMs}`);
        }
        return;
      }

      for (const change of snapshot.docChanges()) {
        const sessionId = change.doc.id;
        if (change.type === 'removed') {
          lastMessageStamp.delete(sessionId);
          adapter.emitJson('session_deleted', { sessionId });
          continue;
        }

        const mapped = mapDocToSessionDTO(sessionId, change.doc.data() as Record<string, unknown>);
        const sessionDto = stripSessionSortMeta(mapped);
        const signature = `${mapped.lastMessageSender}|${mapped.lastMessageText}|${mapped.updatedAtMs}`;
        const prevSignature = lastMessageStamp.get(sessionId);
        lastMessageStamp.set(sessionId, signature);

        if (change.type === 'added') {
          adapter.emitJson('session_created', { session: sessionDto });
        } else if (change.type === 'modified') {
          adapter.emitJson('session_updated', { session: sessionDto });
        }

        // If message content/timestamp changed, fetch latest messages for live thread sync
        if (change.type === 'added' || (prevSignature && prevSignature !== signature)) {
          void getDocs(
            query(
              collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
              where('sessionId', '==', sessionId),
              limit(200)
            )
          )
            .then((msgSnap) => {
              const sorted = msgSnap.docs
                .map((m) => mapDocToMessageDTO(m.id, m.data() as Record<string, unknown>))
                .sort((a, b) => a.createdAtMs - b.createdAtMs);
              const newest = sorted[sorted.length - 1];
              if (newest) {
                adapter.emitJson('message_created', {
                  session: sessionDto,
                  message: stripMessageSortMeta(newest),
                });
              }
            })
            .catch(() => undefined);
        }
      }
    },
    () => {
      // Ignore transient errors
    }
  );
  adapter.addUnsubscriber(sessionsUnsub);

  return adapter as unknown as EventSource;
}
