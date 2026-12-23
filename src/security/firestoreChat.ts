import {
  collection,
  doc,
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
  handleFirestoreError,
  isFirebaseAdminUser,
  OperationType,
} from './firebase';

export const CHAT_SESSIONS_COLLECTION = 'chat_sessions';
export const CHAT_MESSAGES_SUBCOLLECTION = 'messages';
export const VISITOR_CHAT_STORAGE_KEY = 'ulep_live_chat_session_v1';

export type ChatSessionStatus = 'OPEN' | 'CLOSED';
export type ChatSenderRole = 'visitor' | 'company';

export interface ChatSessionRecord {
  id: string;
  sessionId: string;
  visitorName: string;
  topic: string;
  status: ChatSessionStatus;
  lastMessageText: string;
  lastMessageSender: ChatSenderRole;
  unreadByCompany: number;
  unreadByVisitor: number;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  sender: ChatSenderRole;
  senderName: string;
  text: string;
  createdAt: string;
  createdAtMs: number;
}

export interface StoredVisitorChatSession {
  sessionId: string;
  visitorName: string;
  topic: string;
}

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{20,64}$/;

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

export function isValidChatSessionId(sessionId: string): boolean {
  return SESSION_ID_REGEX.test(sessionId);
}

export function generateChatSessionId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `chat_${suffix}`;
}

export function loadStoredVisitorChatSession(): StoredVisitorChatSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VISITOR_CHAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVisitorChatSession>;
    if (
      typeof parsed.sessionId === 'string' &&
      isValidChatSessionId(parsed.sessionId) &&
      typeof parsed.visitorName === 'string' &&
      parsed.visitorName.trim().length > 0
    ) {
      return {
        sessionId: parsed.sessionId,
        visitorName: clampSingleLine(parsed.visitorName, 100),
        topic: clampSingleLine(parsed.topic || 'Información general', 80) || 'Información general',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function saveStoredVisitorChatSession(session: StoredVisitorChatSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(VISITOR_CHAT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(VISITOR_CHAT_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage write errors
  }
}

function mapDocToSession(id: string, data: Record<string, unknown>): ChatSessionRecord {
  const created = parseTimestamp(data.createdAt);
  const updated = parseTimestamp(data.updatedAt ?? data.createdAt);
  const status: ChatSessionStatus = data.status === 'CLOSED' ? 'CLOSED' : 'OPEN';
  const lastMessageSender: ChatSenderRole =
    data.lastMessageSender === 'company' ? 'company' : 'visitor';

  return {
    id,
    sessionId: String(data.sessionId ?? id),
    visitorName: String(data.visitorName ?? 'Visitante'),
    topic: String(data.topic ?? 'Información general'),
    status,
    lastMessageText: String(data.lastMessageText ?? ''),
    lastMessageSender,
    unreadByCompany: clampCount(data.unreadByCompany),
    unreadByVisitor: clampCount(data.unreadByVisitor),
    createdAt: created.iso,
    updatedAt: updated.iso,
    createdAtMs: created.ms,
    updatedAtMs: updated.ms,
  };
}

function mapDocToMessage(id: string, data: Record<string, unknown>): ChatMessageRecord {
  const created = parseTimestamp(data.createdAt);
  const sender: ChatSenderRole = data.sender === 'company' ? 'company' : 'visitor';

  return {
    id,
    sessionId: String(data.sessionId ?? ''),
    sender,
    senderName: String(data.senderName ?? (sender === 'company' ? 'La Fundación ULEP' : 'Visitante')),
    text: String(data.text ?? ''),
    createdAt: created.iso,
    createdAtMs: created.ms,
  };
}

export async function startVisitorChatSession(input: {
  visitorName: string;
  topic: string;
  firstMessage: string;
}): Promise<StoredVisitorChatSession> {
  const visitorName = clampSingleLine(input.visitorName, 100);
  const topic = clampSingleLine(input.topic, 80) || 'Información general';
  const firstMessage = clampMultiline(input.firstMessage, 1000);

  if (!visitorName) {
    throw new Error('Por favor ingresa tu nombre para iniciar el chat.');
  }
  if (!firstMessage) {
    throw new Error('Por favor escribe tu mensaje inicial.');
  }

  const sessionId = generateChatSessionId();
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  const messagesPath = `${sessionPath}/${CHAT_MESSAGES_SUBCOLLECTION}`;

  try {
    await setDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      sessionId,
      visitorName,
      topic,
      status: 'OPEN' as ChatSessionStatus,
      lastMessageText: clampSingleLine(firstMessage, 500),
      lastMessageSender: 'visitor' as ChatSenderRole,
      unreadByCompany: 1,
      unreadByVisitor: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sessionPath);
  }

  try {
    const msgRef = doc(collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION));
    await setDoc(msgRef, {
      sessionId,
      sender: 'visitor' as ChatSenderRole,
      senderName: visitorName,
      text: firstMessage,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, messagesPath);
  }

  const stored: StoredVisitorChatSession = { sessionId, visitorName, topic };
  saveStoredVisitorChatSession(stored);
  return stored;
}

export async function sendVisitorChatMessage(input: {
  sessionId: string;
  visitorName: string;
  text: string;
  currentUnreadByCompany: number;
}): Promise<void> {
  if (!isValidChatSessionId(input.sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const visitorName = clampSingleLine(input.visitorName, 100) || 'Visitante';
  const text = clampMultiline(input.text, 1000);
  if (!text) return;

  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${input.sessionId}`;
  const messagesPath = `${sessionPath}/${CHAT_MESSAGES_SUBCOLLECTION}`;

  try {
    const msgRef = doc(
      collection(db, CHAT_SESSIONS_COLLECTION, input.sessionId, CHAT_MESSAGES_SUBCOLLECTION)
    );
    await setDoc(msgRef, {
      sessionId: input.sessionId,
      sender: 'visitor' as ChatSenderRole,
      senderName: visitorName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, messagesPath);
  }

  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, input.sessionId), {
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'visitor' as ChatSenderRole,
      unreadByCompany: clampCount(input.currentUnreadByCompany + 1),
      unreadByVisitor: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export async function markChatReadByVisitor(sessionId: string): Promise<void> {
  if (!isValidChatSessionId(sessionId)) return;
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      unreadByVisitor: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export function subscribeVisitorSession(
  sessionId: string,
  onData: (session: ChatSessionRecord | null) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  if (!isValidChatSessionId(sessionId)) {
    onData(null);
    return () => undefined;
  }

  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  return onSnapshot(
    doc(db, CHAT_SESSIONS_COLLECTION, sessionId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapDocToSession(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, sessionPath);
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr.message
              : 'No se pudo sincronizar la conversación.'
          );
        }
      }
    }
  );
}

export function subscribeChatMessages(
  sessionId: string,
  onData: (messages: ChatMessageRecord[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  if (!isValidChatSessionId(sessionId)) {
    onData([]);
    return () => undefined;
  }

  const messagesPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}/${CHAT_MESSAGES_SUBCOLLECTION}`;
  const messagesQuery = query(
    collection(db, CHAT_SESSIONS_COLLECTION, sessionId, CHAT_MESSAGES_SUBCOLLECTION),
    where('sessionId', '==', sessionId),
    limit(200)
  );

  return onSnapshot(
    messagesQuery,
    (snapshot) => {
      const items = snapshot.docs
        .map((snap) => mapDocToMessage(snap.id, snap.data() as Record<string, unknown>))
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, messagesPath);
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr.message
              : 'No se pudieron cargar los mensajes del chat.'
          );
        }
      }
    }
  );
}

export function subscribeCompanyChatSessions(
  onData: (sessions: ChatSessionRecord[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    onData([]);
    return () => undefined;
  }

  const sessionsQuery = query(collection(db, CHAT_SESSIONS_COLLECTION), limit(100));

  return onSnapshot(
    sessionsQuery,
    (snapshot) => {
      const items = snapshot.docs
        .map((snap) => mapDocToSession(snap.id, snap.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CHAT_SESSIONS_COLLECTION);
      } catch (structuredErr) {
        if (onError) {
          onError(
            structuredErr instanceof Error
              ? structuredErr.message
              : 'No se pudieron cargar las conversaciones del chat.'
          );
        }
      }
    }
  );
}

export async function sendCompanyChatReply(input: {
  sessionId: string;
  text: string;
  currentUnreadByVisitor: number;
  senderName?: string;
}): Promise<void> {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    throw new Error('Debes iniciar sesión en Modo Empresa para responder mensajes.');
  }
  if (!isValidChatSessionId(input.sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }

  const text = clampMultiline(input.text, 1000);
  if (!text) return;

  const senderName = clampSingleLine(input.senderName || 'La Fundación ULEP', 100);
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${input.sessionId}`;
  const messagesPath = `${sessionPath}/${CHAT_MESSAGES_SUBCOLLECTION}`;

  try {
    const msgRef = doc(
      collection(db, CHAT_SESSIONS_COLLECTION, input.sessionId, CHAT_MESSAGES_SUBCOLLECTION)
    );
    await setDoc(msgRef, {
      sessionId: input.sessionId,
      sender: 'company' as ChatSenderRole,
      senderName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, messagesPath);
  }

  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, input.sessionId), {
      status: 'OPEN' as ChatSessionStatus,
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'company' as ChatSenderRole,
      unreadByCompany: 0,
      unreadByVisitor: clampCount(input.currentUnreadByVisitor + 1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export async function markChatReadByCompany(sessionId: string): Promise<void> {
  if (!isFirebaseAdminUser(auth.currentUser) || !isValidChatSessionId(sessionId)) return;
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      unreadByCompany: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export async function setChatSessionStatus(
  sessionId: string,
  status: ChatSessionStatus
): Promise<void> {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    throw new Error('Debes iniciar sesión en Modo Empresa para cambiar el estado.');
  }
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }
  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, CHAT_SESSIONS_COLLECTION, sessionId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  if (!isFirebaseAdminUser(auth.currentUser)) {
    throw new Error('Debes iniciar sesión en Modo Empresa para eliminar conversaciones.');
  }
  if (!isValidChatSessionId(sessionId)) {
    throw new Error('Sesión de chat inválida.');
  }

  const sessionPath = `${CHAT_SESSIONS_COLLECTION}/${sessionId}`;
  const messagesCol = collection(
    db,
    CHAT_SESSIONS_COLLECTION,
    sessionId,
    CHAT_MESSAGES_SUBCOLLECTION
  );

  try {
    const snap = await getDocs(query(messagesCol, limit(450)));
    const batch = writeBatch(db);
    snap.docs.forEach((msgDoc) => {
      batch.delete(msgDoc.ref);
    });
    batch.delete(doc(db, CHAT_SESSIONS_COLLECTION, sessionId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, sessionPath);
  }
}
