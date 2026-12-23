import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DEFAULT_CHAT_FLOW,
  DEFAULT_CHAT_SHORTCUTS,
  EMPTY_VISITOR_CONTACT,
  type ChatFlowDefinition,
  type ChatQuickShortcut,
  type ChatSessionStatus,
  type EmpresaChatMessageDTO,
  type EmpresaChatSessionDTO,
  type EmpresaLineStats,
  type EmpresaOperatorProfile,
  type EmpresaPermissions,
  type InternalChatNote,
  type PublicChatConfig,
  type SavedChatFlow,
  type VisitorContactInfo,
} from '../types/empresaChat.ts';

interface StoredOperatorRecord {
  id: number;
  username: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  isOwner: boolean;
  isActive: boolean;
  permLinea: boolean;
  permChat: boolean;
  permFlujos: boolean;
  permConfig: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredSettingsRecord {
  isChatOnline: boolean;
  whatsappPhone: string;
  whatsappMessage: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  flowEnabled: boolean;
  flow: ChatFlowDefinition;
  flows: SavedChatFlow[];
  shortcuts: ChatQuickShortcut[];
  updatedBy: string;
  updatedAt: string;
}

interface StoredSessionRecord {
  sessionId: string;
  visitorName: string;
  topic: string;
  status: ChatSessionStatus;
  lastMessageText: string;
  lastMessageSender: 'visitor' | 'company' | 'bot';
  unreadByCompany: number;
  unreadByVisitor: number;
  contact: VisitorContactInfo;
  internalNotes: InternalChatNote[];
  createdAt: string;
  updatedAt: string;
}

interface FallbackStoreState {
  nextUserId: number;
  nextMessageId: number;
  users: StoredOperatorRecord[];
  settings: StoredSettingsRecord;
  sessions: StoredSessionRecord[];
  messages: EmpresaChatMessageDTO[];
}

export interface FallbackHelpers {
  clampSingleLine: (value: unknown, maxLen: number) => string;
  clampMultiline: (value: unknown, maxLen: number) => string;
  normalizeUsername: (raw: string) => string;
  sanitizeWhatsappPhone: (raw: unknown) => string;
  hashPasswordWithSalt: (password: string, salt?: string) => { salt: string; passwordHash: string };
  verifyPasswordWithSalt: (password: string, salt: string, expectedHashHex: string) => boolean;
  sanitizeFlowDefinition: (raw: unknown) => ChatFlowDefinition;
  sanitizeChatShortcuts: (raw: unknown) => ChatQuickShortcut[];
  sanitizeSavedFlowsCatalog: (raw: unknown) => SavedChatFlow[];
}

const FALLBACK_STORE_PATH = path.join(os.tmpdir(), 'ulep-empresa-chat-store.json');

function createDefaultState(): FallbackStoreState {
  const now = new Date().toISOString();
  return {
    nextUserId: 1,
    nextMessageId: 1,
    users: [],
    settings: {
      isChatOnline: true,
      whatsappPhone: '573169008561',
      whatsappMessage: 'Hola La Fundación ULEP, me gustaría recibir información.',
      welcomeTitle: 'Chat en línea',
      welcomeSubtitle: 'La Fundación ULEP',
      flowEnabled: true,
      flow: DEFAULT_CHAT_FLOW,
      flows: [
        {
          id: 'flow_principal',
          name: 'Flujo principal de atención',
          description: 'Bienvenida y rutas rápidas para visitantes de La Fundación ULEP.',
          isActive: true,
          flow: DEFAULT_CHAT_FLOW,
          updatedAt: now,
        },
      ],
      shortcuts: DEFAULT_CHAT_SHORTCUTS,
      updatedBy: 'system',
      updatedAt: now,
    },
    sessions: [],
    messages: [],
  };
}

let loadedState: FallbackStoreState | null = null;

function ensureLoaded(): FallbackStoreState {
  if (loadedState) return loadedState;
  const fallback = createDefaultState();
  try {
    if (fs.existsSync(FALLBACK_STORE_PATH)) {
      const raw = fs.readFileSync(FALLBACK_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<FallbackStoreState> | null;
      if (parsed && typeof parsed === 'object') {
        loadedState = {
          nextUserId:
            typeof parsed.nextUserId === 'number' && parsed.nextUserId >= 1
              ? parsed.nextUserId
              : 1,
          nextMessageId:
            typeof parsed.nextMessageId === 'number' && parsed.nextMessageId >= 1
              ? parsed.nextMessageId
              : 1,
          users: Array.isArray(parsed.users) ? parsed.users : [],
          settings: parsed.settings
            ? { ...fallback.settings, ...parsed.settings }
            : fallback.settings,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        };
        return loadedState;
      }
    }
  } catch {
    // Start cleanly if fallback file is unreadable
  }
  loadedState = fallback;
  return loadedState;
}

function persistState(): void {
  if (!loadedState) return;
  try {
    if (loadedState.sessions.length > 200) {
      const kept = loadedState.sessions.slice(0, 200);
      const keptIds = new Set(kept.map((s) => s.sessionId));
      loadedState.sessions = kept;
      loadedState.messages = loadedState.messages.filter((m) => keptIds.has(m.sessionId));
    }
    fs.writeFileSync(FALLBACK_STORE_PATH, JSON.stringify(loadedState), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal: keep in-memory state operational
  }
}

function toOperatorProfile(row: StoredOperatorRecord): EmpresaOperatorProfile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    isOwner: row.isOwner,
    isActive: row.isActive,
    permLinea: row.permLinea,
    permChat: row.permChat,
    permFlujos: row.permFlujos,
    permConfig: row.permConfig,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSessionDTO(
  row: StoredSessionRecord,
  includePrivate = false
): EmpresaChatSessionDTO {
  return {
    sessionId: row.sessionId,
    visitorName: row.visitorName,
    topic: row.topic,
    status: row.status,
    lastMessageText: row.lastMessageText,
    lastMessageSender: row.lastMessageSender,
    unreadByCompany: row.unreadByCompany,
    unreadByVisitor: row.unreadByVisitor,
    ...(includePrivate
      ? {
          contact: { ...EMPTY_VISITOR_CONTACT, ...row.contact, fullName: row.contact?.fullName || row.visitorName },
          internalNotes: Array.isArray(row.internalNotes) ? row.internalNotes : [],
        }
      : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toPublicConfig(settings: StoredSettingsRecord): PublicChatConfig {
  return {
    isChatOnline: settings.isChatOnline,
    whatsappPhone: settings.whatsappPhone,
    whatsappMessage: settings.whatsappMessage,
    welcomeTitle: settings.welcomeTitle,
    welcomeSubtitle: settings.welcomeSubtitle,
    flowEnabled: settings.flowEnabled,
    flow: settings.flow,
    updatedAt: settings.updatedAt,
  };
}

export function createEmpresaChatFallback(h: FallbackHelpers) {
  return {
    countEmpresaChatUsers(): number {
      return ensureLoaded().users.length;
    },

    claimPrimaryEmpresaOwner(input: {
      username: string;
      displayName: string;
      password: string;
    }): EmpresaOperatorProfile | null {
      const state = ensureLoaded();
      if (state.users.length > 0) return null;

      const username = h.normalizeUsername(input.username);
      const displayName = h.clampSingleLine(input.displayName || username, 100);
      const { salt, passwordHash } = h.hashPasswordWithSalt(input.password);
      const now = new Date().toISOString();

      const record: StoredOperatorRecord = {
        id: state.nextUserId++,
        username,
        displayName,
        salt,
        passwordHash,
        isOwner: true,
        isActive: true,
        permLinea: true,
        permChat: true,
        permFlujos: true,
        permConfig: true,
        createdAt: now,
        updatedAt: now,
      };
      state.users.push(record);
      persistState();
      return toOperatorProfile(record);
    },

    authenticateEmpresaUser(
      rawUsername: string,
      password: string
    ): EmpresaOperatorProfile | null {
      const state = ensureLoaded();
      const username = h.normalizeUsername(rawUsername);
      const row = state.users.find((u) => u.username === username);
      if (!row || !row.isActive) return null;
      if (!h.verifyPasswordWithSalt(password, row.salt, row.passwordHash)) return null;
      return toOperatorProfile(row);
    },

    getEmpresaUserById(id: number): EmpresaOperatorProfile | null {
      const row = ensureLoaded().users.find((u) => u.id === id);
      return row ? toOperatorProfile(row) : null;
    },

    listEmpresaUsers(): EmpresaOperatorProfile[] {
      const users = [...ensureLoaded().users];
      users.sort((a, b) => {
        if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
        return a.id - b.id;
      });
      return users.map(toOperatorProfile);
    },

    createEmpresaOperator(input: {
      username: string;
      displayName: string;
      password: string;
      permissions: EmpresaPermissions;
    }): EmpresaOperatorProfile {
      const state = ensureLoaded();
      const username = h.normalizeUsername(input.username);
      if (state.users.some((u) => u.username === username)) {
        throw new Error('duplicate key value violates unique constraint');
      }
      const displayName = h.clampSingleLine(input.displayName || username, 100);
      const { salt, passwordHash } = h.hashPasswordWithSalt(input.password);
      const now = new Date().toISOString();

      const record: StoredOperatorRecord = {
        id: state.nextUserId++,
        username,
        displayName,
        salt,
        passwordHash,
        isOwner: false,
        isActive: true,
        permLinea: Boolean(input.permissions.permLinea),
        permChat: Boolean(input.permissions.permChat),
        permFlujos: Boolean(input.permissions.permFlujos),
        permConfig: Boolean(input.permissions.permConfig),
        createdAt: now,
        updatedAt: now,
      };
      state.users.push(record);
      persistState();
      return toOperatorProfile(record);
    },

    updateEmpresaOperator(
      id: number,
      input: {
        displayName?: string;
        isActive?: boolean;
        password?: string;
        permissions?: Partial<EmpresaPermissions>;
      }
    ): EmpresaOperatorProfile | null {
      const state = ensureLoaded();
      const row = state.users.find((u) => u.id === id);
      if (!row) return null;

      if (typeof input.displayName === 'string' && input.displayName.trim()) {
        row.displayName = h.clampSingleLine(input.displayName, 100);
      }
      if (!row.isOwner) {
        if (typeof input.isActive === 'boolean') row.isActive = input.isActive;
        if (input.permissions) {
          if (typeof input.permissions.permLinea === 'boolean') {
            row.permLinea = input.permissions.permLinea;
          }
          if (typeof input.permissions.permChat === 'boolean') {
            row.permChat = input.permissions.permChat;
          }
          if (typeof input.permissions.permFlujos === 'boolean') {
            row.permFlujos = input.permissions.permFlujos;
          }
          if (typeof input.permissions.permConfig === 'boolean') {
            row.permConfig = input.permissions.permConfig;
          }
        }
      }
      if (typeof input.password === 'string' && input.password.trim().length >= 6) {
        const hashed = h.hashPasswordWithSalt(input.password.trim());
        row.salt = hashed.salt;
        row.passwordHash = hashed.passwordHash;
      }
      row.updatedAt = new Date().toISOString();
      persistState();
      return toOperatorProfile(row);
    },

    deleteEmpresaOperator(id: number): boolean {
      const state = ensureLoaded();
      const idx = state.users.findIndex((u) => u.id === id);
      if (idx === -1 || state.users[idx].isOwner) return false;
      state.users.splice(idx, 1);
      persistState();
      return true;
    },

    getPublicChatConfig(): PublicChatConfig {
      return toPublicConfig(ensureLoaded().settings);
    },

    updateLineSettings(input: {
      isChatOnline: boolean;
      whatsappPhone: string;
      whatsappMessage: string;
      welcomeTitle?: string;
      welcomeSubtitle?: string;
      updatedBy: string;
    }): PublicChatConfig {
      const state = ensureLoaded();
      state.settings = {
        ...state.settings,
        isChatOnline: Boolean(input.isChatOnline),
        whatsappPhone: h.sanitizeWhatsappPhone(input.whatsappPhone),
        whatsappMessage:
          h.clampSingleLine(input.whatsappMessage, 300) ||
          'Hola La Fundación ULEP, me gustaría recibir información.',
        welcomeTitle:
          h.clampSingleLine(input.welcomeTitle || 'Chat en línea', 60) || 'Chat en línea',
        welcomeSubtitle:
          h.clampSingleLine(input.welcomeSubtitle || 'La Fundación ULEP', 80) ||
          'La Fundación ULEP',
        updatedBy: h.clampSingleLine(input.updatedBy, 80),
        updatedAt: new Date().toISOString(),
      };
      persistState();
      return toPublicConfig(state.settings);
    },

    updateChatFlowSettings(input: {
      flowEnabled: boolean;
      flow: unknown;
      updatedBy: string;
    }): PublicChatConfig {
      const state = ensureLoaded();
      const cleanFlow = h.sanitizeFlowDefinition(input.flow);
      state.settings = {
        ...state.settings,
        flowEnabled: Boolean(input.flowEnabled),
        flow: cleanFlow,
        updatedBy: h.clampSingleLine(input.updatedBy, 80),
        updatedAt: new Date().toISOString(),
      };
      persistState();
      return toPublicConfig(state.settings);
    },

    getSavedFlowsCatalog(): {
      flows: SavedChatFlow[];
      whatsappPhone: string;
      whatsappMessage: string;
    } {
      const s = ensureLoaded().settings;
      const flows =
        s.flows.length > 0
          ? s.flows
          : [
              {
                id: 'flow_principal',
                name: 'Flujo principal de atención',
                description: 'Bienvenida y rutas rápidas para visitantes de La Fundación ULEP.',
                isActive: s.flowEnabled,
                flow: s.flow,
                updatedAt: s.updatedAt,
              },
            ];
      return {
        flows,
        whatsappPhone: s.whatsappPhone,
        whatsappMessage: s.whatsappMessage,
      };
    },

    saveSavedFlowsCatalog(input: {
      flows: unknown;
      updatedBy: string;
    }): { flows: SavedChatFlow[]; config: PublicChatConfig } {
      const state = ensureLoaded();
      const cleanFlows = h.sanitizeSavedFlowsCatalog(input.flows);
      const activeFlow = cleanFlows.find((f) => f.isActive) ?? null;
      state.settings = {
        ...state.settings,
        flows: cleanFlows,
        flowEnabled: Boolean(activeFlow),
        flow: activeFlow ? activeFlow.flow : DEFAULT_CHAT_FLOW,
        updatedBy: h.clampSingleLine(input.updatedBy, 80),
        updatedAt: new Date().toISOString(),
      };
      persistState();
      return { flows: cleanFlows, config: toPublicConfig(state.settings) };
    },

    getChatShortcuts(): ChatQuickShortcut[] {
      const s = ensureLoaded().settings;
      return Array.isArray(s.shortcuts) ? s.shortcuts : DEFAULT_CHAT_SHORTCUTS;
    },

    saveChatShortcuts(input: {
      shortcuts: unknown;
      updatedBy: string;
    }): ChatQuickShortcut[] {
      const state = ensureLoaded();
      const cleanShortcuts = h.sanitizeChatShortcuts(input.shortcuts);
      state.settings = {
        ...state.settings,
        shortcuts: cleanShortcuts,
        updatedBy: h.clampSingleLine(input.updatedBy, 80),
        updatedAt: new Date().toISOString(),
      };
      persistState();
      return cleanShortcuts;
    },

    getLineStats(): EmpresaLineStats {
      const rows = ensureLoaded().sessions;
      let openSessions = 0;
      let totalUnread = 0;
      for (const r of rows) {
        if (r.status === 'OPEN') openSessions += 1;
        totalUnread += r.unreadByCompany;
      }
      return { totalSessions: rows.length, openSessions, totalUnread };
    },

    createChatSession(input: {
      visitorName: string;
      topic: string;
      firstMessage: string;
      flowSummary?: string;
    }): { session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] } {
      const state = ensureLoaded();
      const sessionId = `chat_${crypto.randomBytes(18).toString('base64url')}`;
      const visitorName = h.clampSingleLine(input.visitorName, 100) || 'Visitante';
      const topic = h.clampSingleLine(input.topic, 80) || 'Información general';
      const firstMessage = h.clampMultiline(input.firstMessage, 1000);
      const flowSummary = h.clampMultiline(input.flowSummary ?? '', 500);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const session: StoredSessionRecord = {
        sessionId,
        visitorName,
        topic,
        status: 'OPEN',
        lastMessageText: h.clampSingleLine(firstMessage, 500),
        lastMessageSender: 'visitor',
        unreadByCompany: 1,
        unreadByVisitor: 0,
        contact: { ...EMPTY_VISITOR_CONTACT, fullName: visitorName },
        internalNotes: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.sessions.unshift(session);

      const createdMessages: EmpresaChatMessageDTO[] = [];
      if (flowSummary) {
        createdMessages.push({
          id: state.nextMessageId++,
          sessionId,
          sender: 'bot',
          senderName: 'Flujo automático',
          text: flowSummary,
          createdAt: nowIso,
        });
      }
      createdMessages.push({
        id: state.nextMessageId++,
        sessionId,
        sender: 'visitor',
        senderName: visitorName,
        text: firstMessage,
        createdAt: new Date(nowMs + 1).toISOString(),
      });
      state.messages.push(...createdMessages);
      persistState();

      return {
        session: toSessionDTO(session, false),
        messages: createdMessages,
      };
    },

    getChatSessionWithMessages(
      sessionId: string,
      includePrivate = false
    ): { session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] } | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;
      const messages = state.messages
        .filter((m) => m.sessionId === sessionId)
        .sort((a, b) => a.id - b.id);
      return {
        session: toSessionDTO(session, includePrivate),
        messages,
      };
    },

    listAllChatSessions(): EmpresaChatSessionDTO[] {
      const sessions = [...ensureLoaded().sessions];
      sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return sessions.slice(0, 150).map((s) => toSessionDTO(s, true));
    },

    appendVisitorMessage(input: {
      sessionId: string;
      visitorName?: string;
      text: string;
    }): { session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO } | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === input.sessionId);
      if (!session || session.status !== 'OPEN') return null;

      const text = h.clampMultiline(input.text, 1000);
      if (!text) return null;
      const senderName = h.clampSingleLine(input.visitorName || session.visitorName, 100);
      const nowIso = new Date().toISOString();

      const message: EmpresaChatMessageDTO = {
        id: state.nextMessageId++,
        sessionId: input.sessionId,
        sender: 'visitor',
        senderName,
        text,
        createdAt: nowIso,
      };
      state.messages.push(message);
      session.lastMessageText = h.clampSingleLine(text, 500);
      session.lastMessageSender = 'visitor';
      session.unreadByCompany = Math.min(10000, session.unreadByCompany + 1);
      session.unreadByVisitor = 0;
      session.updatedAt = nowIso;
      persistState();

      return { session: toSessionDTO(session, false), message };
    },

    appendCompanyReply(input: {
      sessionId: string;
      senderName: string;
      text: string;
    }): { session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO } | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === input.sessionId);
      if (!session) return null;

      const text = h.clampMultiline(input.text, 1000);
      if (!text) return null;
      const senderName = h.clampSingleLine(input.senderName || 'La Fundación ULEP', 100);
      const nowIso = new Date().toISOString();

      const message: EmpresaChatMessageDTO = {
        id: state.nextMessageId++,
        sessionId: input.sessionId,
        sender: 'company',
        senderName,
        text,
        createdAt: nowIso,
      };
      state.messages.push(message);
      session.status = 'OPEN';
      session.lastMessageText = h.clampSingleLine(text, 500);
      session.lastMessageSender = 'company';
      session.unreadByCompany = 0;
      session.unreadByVisitor = Math.min(10000, session.unreadByVisitor + 1);
      session.updatedAt = nowIso;
      persistState();

      return { session: toSessionDTO(session, false), message };
    },

    markSessionRead(
      sessionId: string,
      reader: 'company' | 'visitor'
    ): EmpresaChatSessionDTO | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;
      if (reader === 'company') session.unreadByCompany = 0;
      else session.unreadByVisitor = 0;
      persistState();
      return toSessionDTO(session, false);
    },

    setSessionStatus(
      sessionId: string,
      status: ChatSessionStatus
    ): EmpresaChatSessionDTO | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;
      session.status = status;
      session.updatedAt = new Date().toISOString();
      persistState();
      return toSessionDTO(session, false);
    },

    deleteChatSessionById(sessionId: string): boolean {
      const state = ensureLoaded();
      const idx = state.sessions.findIndex((s) => s.sessionId === sessionId);
      if (idx === -1) return false;
      state.sessions.splice(idx, 1);
      state.messages = state.messages.filter((m) => m.sessionId !== sessionId);
      persistState();
      return true;
    },

    updateSessionContact(
      sessionId: string,
      rawContact: Partial<VisitorContactInfo>
    ): EmpresaChatSessionDTO | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;

      const fullName =
        h.clampSingleLine(rawContact.fullName ?? session.visitorName, 120) || session.visitorName;
      session.visitorName = fullName;
      session.contact = {
        fullName,
        documentId: h.clampSingleLine(rawContact.documentId ?? '', 40),
        phone: h.clampSingleLine(rawContact.phone ?? '', 40),
        email: h.clampSingleLine(rawContact.email ?? '', 120),
        city: h.clampSingleLine(rawContact.city ?? '', 80),
        personType: h.clampSingleLine(rawContact.personType ?? 'Persona', 40) || 'Persona',
        observations: h.clampMultiline(rawContact.observations ?? '', 600),
      };
      persistState();
      return toSessionDTO(session, true);
    },

    addSessionInternalNote(input: {
      sessionId: string;
      authorName: string;
      authorUsername: string;
      text: string;
    }): { session: EmpresaChatSessionDTO; note: InternalChatNote } | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === input.sessionId);
      if (!session) return null;
      const text = h.clampMultiline(input.text, 1000);
      if (!text) return null;

      const note: InternalChatNote = {
        id: `note_${crypto.randomBytes(8).toString('hex')}`,
        authorName: h.clampSingleLine(input.authorName || 'Equipo ULEP', 100),
        authorUsername: h.clampSingleLine(input.authorUsername || '', 60),
        text,
        createdAt: new Date().toISOString(),
      };
      session.internalNotes = [...session.internalNotes.slice(-99), note];
      persistState();
      return { session: toSessionDTO(session, true), note };
    },

    deleteSessionInternalNote(
      sessionId: string,
      noteId: string
    ): EmpresaChatSessionDTO | null {
      const state = ensureLoaded();
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;
      session.internalNotes = session.internalNotes.filter((n) => n.id !== noteId);
      persistState();
      return toSessionDTO(session, true);
    },
  };
}
