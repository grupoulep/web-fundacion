import crypto from 'crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  empresaChatMessages,
  empresaChatSessions,
  empresaChatSettings,
  empresaChatUsers,
} from './schema.ts';
import {
  DEFAULT_CHAT_FLOW,
  DEFAULT_CHAT_SHORTCUTS,
  EMPTY_VISITOR_CONTACT,
  type ChatFlowDefinition,
  type ChatFlowNode,
  type ChatFlowOption,
  type ChatMessageSender,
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

const GLOBAL_SETTINGS_KEY = 'global';
const USERNAME_REGEX = /^[a-z0-9._@+-]{3,80}$/;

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

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

export function sanitizeWhatsappPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D+/g, '').slice(0, 15);
  return digits.length >= 7 ? digits : '573169008561';
}

export function hashPasswordWithSalt(password: string, salt?: string): {
  salt: string;
  passwordHash: string;
} {
  const finalSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, finalSalt, 32).toString('hex');
  return { salt: finalSalt, passwordHash };
}

export function verifyPasswordWithSalt(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function sanitizeFlowDefinition(raw: unknown): ChatFlowDefinition {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_CHAT_FLOW;
  }
  const obj = raw as { startNodeId?: unknown; nodes?: unknown };
  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    return DEFAULT_CHAT_FLOW;
  }

  const sanitizedNodes: ChatFlowNode[] = [];
  const seenIds = new Set<string>();

  for (const item of obj.nodes.slice(0, 25)) {
    if (!item || typeof item !== 'object') continue;
    const nodeObj = item as Record<string, unknown>;
    const rawId = clampSingleLine(nodeObj.id, 40).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!rawId || seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const title = clampSingleLine(nodeObj.title, 80) || 'Paso de conversación';
    const message = clampMultiline(nodeObj.message, 800) || '¿En qué podemos ayudarte?';

    const rawOptions = Array.isArray(nodeObj.options) ? nodeObj.options : [];
    const options: ChatFlowOption[] = [];
    const seenOptIds = new Set<string>();

    for (const opt of rawOptions.slice(0, 8)) {
      if (!opt || typeof opt !== 'object') continue;
      const optObj = opt as Record<string, unknown>;
      const optId =
        clampSingleLine(optObj.id, 40).replace(/[^a-zA-Z0-9_-]/g, '') ||
        `opt_${options.length + 1}`;
      if (seenOptIds.has(optId)) continue;
      seenOptIds.add(optId);

      const label = clampSingleLine(optObj.label, 80);
      if (!label) continue;

      const rawAction = String(optObj.action ?? 'handoff');
      const action: ChatFlowOption['action'] =
        rawAction === 'next' || rawAction === 'whatsapp' ? rawAction : 'handoff';
      const nextNodeId =
        action === 'next'
          ? clampSingleLine(optObj.nextNodeId, 40).replace(/[^a-zA-Z0-9_-]/g, '')
          : undefined;

      options.push({
        id: optId,
        label,
        action,
        ...(nextNodeId ? { nextNodeId } : {}),
      });
    }

    let position: { x: number; y: number } | undefined;
    if (nodeObj.position && typeof nodeObj.position === 'object') {
      const posObj = nodeObj.position as { x?: unknown; y?: unknown };
      const px = Number(posObj.x);
      const py = Number(posObj.y);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        position = {
          x: Math.max(0, Math.min(4000, Math.round(px))),
          y: Math.max(0, Math.min(4000, Math.round(py))),
        };
      }
    }

    sanitizedNodes.push({
      id: rawId,
      title,
      message,
      options,
      ...(position ? { position } : {}),
    });
  }

  if (sanitizedNodes.length === 0) {
    return DEFAULT_CHAT_FLOW;
  }

  const requestedStart = clampSingleLine(obj.startNodeId, 40).replace(/[^a-zA-Z0-9_-]/g, '');
  const startNodeId = seenIds.has(requestedStart) ? requestedStart : sanitizedNodes[0].id;

  // Ensure every 'next' option points to an existing node
  const normalizedNodes = sanitizedNodes.map((node) => ({
    ...node,
    options: node.options.map((opt) =>
      opt.action === 'next' && (!opt.nextNodeId || !seenIds.has(opt.nextNodeId))
        ? { ...opt, nextNodeId: startNodeId }
        : opt
    ),
  }));

  return {
    startNodeId,
    nodes: normalizedNodes,
  };
}

function serializeOperator(row: typeof empresaChatUsers.$inferSelect): EmpresaOperatorProfile {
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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parseVisitorContact(rawJson: string, fallbackName: string): VisitorContactInfo {
  try {
    const parsed = JSON.parse(rawJson) as Partial<VisitorContactInfo> | null;
    if (parsed && typeof parsed === 'object') {
      return {
        fullName: clampSingleLine(parsed.fullName ?? fallbackName, 120) || fallbackName,
        documentId: clampSingleLine(parsed.documentId ?? '', 40),
        phone: clampSingleLine(parsed.phone ?? '', 40),
        email: clampSingleLine(parsed.email ?? '', 120),
        city: clampSingleLine(parsed.city ?? '', 80),
        personType: clampSingleLine(parsed.personType ?? 'Persona', 40) || 'Persona',
        observations: clampMultiline(parsed.observations ?? '', 600),
      };
    }
  } catch {
    // Ignore malformed JSON
  }
  return { ...EMPTY_VISITOR_CONTACT, fullName: fallbackName };
}

function parseInternalNotes(rawJson: string): InternalChatNote[] {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const notes: InternalChatNote[] = [];
    for (const item of parsed.slice(0, 100)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = clampSingleLine(obj.id, 60);
      const text = clampMultiline(obj.text, 1000);
      if (!id || !text) continue;
      notes.push({
        id,
        authorName: clampSingleLine(obj.authorName || 'Equipo ULEP', 100),
        authorUsername: clampSingleLine(obj.authorUsername || '', 60),
        text,
        createdAt:
          typeof obj.createdAt === 'string' && obj.createdAt.trim()
            ? obj.createdAt
            : new Date().toISOString(),
      });
    }
    return notes;
  } catch {
    return [];
  }
}

export function sanitizeChatShortcuts(raw: unknown): ChatQuickShortcut[] {
  if (!Array.isArray(raw)) return DEFAULT_CHAT_SHORTCUTS;
  const list: ChatQuickShortcut[] = [];
  const seenTriggers = new Set<string>();

  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const trigger = clampSingleLine(obj.trigger, 30)
      .toLowerCase()
      .replace(/^\/+/, '')
      .replace(/[^a-z0-9_-]/g, '');
    const text = clampMultiline(obj.text, 800);
    if (!trigger || !text || seenTriggers.has(trigger)) continue;
    seenTriggers.add(trigger);

    const id =
      clampSingleLine(obj.id, 40).replace(/[^a-zA-Z0-9_-]/g, '') ||
      `sc_${list.length + 1}_${Date.now().toString(36)}`;
    const title = clampSingleLine(obj.title, 60) || trigger;
    list.push({ id, trigger, title, text });
  }

  return list;
}

export function sanitizeSavedFlowsCatalog(raw: unknown): SavedChatFlow[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: SavedChatFlow[] = [];
  const seenIds = new Set<string>();
  let activeAlreadyFound = false;

  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id =
      clampSingleLine(obj.id, 48).replace(/[^a-zA-Z0-9_-]/g, '') ||
      `flow_${sanitized.length + 1}_${Date.now().toString(36)}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const name = clampSingleLine(obj.name, 80) || `Flujo ${sanitized.length + 1}`;
    const description = clampSingleLine(obj.description ?? '', 200);
    const wantsActive = Boolean(obj.isActive);
    const isActive = wantsActive && !activeAlreadyFound;
    if (isActive) activeAlreadyFound = true;

    const flow = sanitizeFlowDefinition(obj.flow);
    const updatedAt =
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString();

    sanitized.push({ id, name, description, isActive, flow, updatedAt });
  }

  return sanitized;
}

function serializeSession(
  row: typeof empresaChatSessions.$inferSelect,
  includePrivate = false
): EmpresaChatSessionDTO {
  const status: ChatSessionStatus = row.status === 'CLOSED' ? 'CLOSED' : 'OPEN';
  const lastMessageSender: ChatMessageSender =
    row.lastMessageSender === 'company'
      ? 'company'
      : row.lastMessageSender === 'bot'
        ? 'bot'
        : 'visitor';
  return {
    sessionId: row.sessionId,
    visitorName: row.visitorName,
    topic: row.topic,
    status,
    lastMessageText: row.lastMessageText,
    lastMessageSender,
    unreadByCompany: row.unreadByCompany,
    unreadByVisitor: row.unreadByVisitor,
    ...(includePrivate
      ? {
          contact: parseVisitorContact(row.contactJson, row.visitorName),
          internalNotes: parseInternalNotes(row.internalNotesJson),
        }
      : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeMessage(row: typeof empresaChatMessages.$inferSelect): EmpresaChatMessageDTO {
  const sender: ChatMessageSender =
    row.sender === 'company' ? 'company' : row.sender === 'bot' ? 'bot' : 'visitor';
  return {
    id: row.id,
    sessionId: row.sessionId,
    sender,
    senderName: row.senderName,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

// ============================================================================
// USERS & RBAC
// ============================================================================

export async function countEmpresaChatUsers(): Promise<number> {
  const rows = await db.select({ id: empresaChatUsers.id }).from(empresaChatUsers);
  return rows.length;
}

export async function claimPrimaryEmpresaOwner(input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<EmpresaOperatorProfile | null> {
  const existingCount = await countEmpresaChatUsers();
  if (existingCount > 0) return null;

  const username = normalizeUsername(input.username);
  const displayName = clampSingleLine(input.displayName || username, 100);
  const { salt, passwordHash } = hashPasswordWithSalt(input.password);

  try {
    const inserted = await db
      .insert(empresaChatUsers)
      .values({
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
      })
      .returning();
    return inserted[0] ? serializeOperator(inserted[0]) : null;
  } catch {
    return null;
  }
}

export async function authenticateEmpresaUser(
  rawUsername: string,
  password: string
): Promise<EmpresaOperatorProfile | null> {
  const username = normalizeUsername(rawUsername);
  const rows = await db
    .select()
    .from(empresaChatUsers)
    .where(eq(empresaChatUsers.username, username))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;
  const ok = verifyPasswordWithSalt(password, row.salt, row.passwordHash);
  if (!ok) return null;
  return serializeOperator(row);
}

export async function getEmpresaUserById(id: number): Promise<EmpresaOperatorProfile | null> {
  const rows = await db
    .select()
    .from(empresaChatUsers)
    .where(eq(empresaChatUsers.id, id))
    .limit(1);
  return rows[0] ? serializeOperator(rows[0]) : null;
}

export async function listEmpresaUsers(): Promise<EmpresaOperatorProfile[]> {
  const rows = await db
    .select()
    .from(empresaChatUsers)
    .orderBy(desc(empresaChatUsers.isOwner), asc(empresaChatUsers.id));
  return rows.map(serializeOperator);
}

export async function createEmpresaOperator(input: {
  username: string;
  displayName: string;
  password: string;
  permissions: EmpresaPermissions;
}): Promise<EmpresaOperatorProfile> {
  const username = normalizeUsername(input.username);
  const displayName = clampSingleLine(input.displayName || username, 100);
  const { salt, passwordHash } = hashPasswordWithSalt(input.password);

  const inserted = await db
    .insert(empresaChatUsers)
    .values({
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
    })
    .returning();

  return serializeOperator(inserted[0]);
}

export async function updateEmpresaOperator(
  id: number,
  input: {
    displayName?: string;
    isActive?: boolean;
    password?: string;
    permissions?: Partial<EmpresaPermissions>;
  }
): Promise<EmpresaOperatorProfile | null> {
  const existingRows = await db
    .select()
    .from(empresaChatUsers)
    .where(eq(empresaChatUsers.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return null;

  const updates: Partial<typeof empresaChatUsers.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof input.displayName === 'string' && input.displayName.trim()) {
    updates.displayName = clampSingleLine(input.displayName, 100);
  }

  if (!existing.isOwner) {
    if (typeof input.isActive === 'boolean') {
      updates.isActive = input.isActive;
    }
    if (input.permissions) {
      if (typeof input.permissions.permLinea === 'boolean') {
        updates.permLinea = input.permissions.permLinea;
      }
      if (typeof input.permissions.permChat === 'boolean') {
        updates.permChat = input.permissions.permChat;
      }
      if (typeof input.permissions.permFlujos === 'boolean') {
        updates.permFlujos = input.permissions.permFlujos;
      }
      if (typeof input.permissions.permConfig === 'boolean') {
        updates.permConfig = input.permissions.permConfig;
      }
    }
  }

  if (typeof input.password === 'string' && input.password.trim().length >= 6) {
    const hashed = hashPasswordWithSalt(input.password.trim());
    updates.salt = hashed.salt;
    updates.passwordHash = hashed.passwordHash;
  }

  const updated = await db
    .update(empresaChatUsers)
    .set(updates)
    .where(eq(empresaChatUsers.id, id))
    .returning();

  return updated[0] ? serializeOperator(updated[0]) : null;
}

export async function deleteEmpresaOperator(id: number): Promise<boolean> {
  const existingRows = await db
    .select()
    .from(empresaChatUsers)
    .where(eq(empresaChatUsers.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing || existing.isOwner) return false;

  await db.delete(empresaChatUsers).where(eq(empresaChatUsers.id, id));
  return true;
}

// ============================================================================
// LINE SETTINGS & CONVERSATION FLOW
// ============================================================================

export async function getPublicChatConfig(): Promise<PublicChatConfig> {
  const rows = await db
    .select()
    .from(empresaChatSettings)
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .limit(1);

  if (!rows[0]) {
    const inserted = await db
      .insert(empresaChatSettings)
      .values({
        slotKey: GLOBAL_SETTINGS_KEY,
        isChatOnline: true,
        whatsappPhone: '573169008561',
        whatsappMessage: 'Hola La Fundación ULEP, me gustaría recibir información.',
        welcomeTitle: 'Chat en línea',
        welcomeSubtitle: 'La Fundación ULEP',
        flowEnabled: true,
        flowJson: JSON.stringify(DEFAULT_CHAT_FLOW),
        updatedBy: 'system',
      })
      .onConflictDoNothing()
      .returning();

    const row = inserted[0];
    if (row) {
      return {
        isChatOnline: row.isChatOnline,
        whatsappPhone: row.whatsappPhone,
        whatsappMessage: row.whatsappMessage,
        welcomeTitle: row.welcomeTitle,
        welcomeSubtitle: row.welcomeSubtitle,
        flowEnabled: row.flowEnabled,
        flow: DEFAULT_CHAT_FLOW,
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    const fallbackRows = await db
      .select()
      .from(empresaChatSettings)
      .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
      .limit(1);
    const fb = fallbackRows[0];
    if (!fb) {
      return {
        isChatOnline: true,
        whatsappPhone: '573169008561',
        whatsappMessage: 'Hola La Fundación ULEP, me gustaría recibir información.',
        welcomeTitle: 'Chat en línea',
        welcomeSubtitle: 'La Fundación ULEP',
        flowEnabled: true,
        flow: DEFAULT_CHAT_FLOW,
        updatedAt: new Date().toISOString(),
      };
    }
    return mapSettingsRow(fb);
  }

  return mapSettingsRow(rows[0]);
}

function mapSettingsRow(row: typeof empresaChatSettings.$inferSelect): PublicChatConfig {
  let parsedFlow: ChatFlowDefinition = DEFAULT_CHAT_FLOW;
  try {
    parsedFlow = sanitizeFlowDefinition(JSON.parse(row.flowJson));
  } catch {
    parsedFlow = DEFAULT_CHAT_FLOW;
  }

  return {
    isChatOnline: row.isChatOnline,
    whatsappPhone: row.whatsappPhone,
    whatsappMessage: row.whatsappMessage,
    welcomeTitle: row.welcomeTitle,
    welcomeSubtitle: row.welcomeSubtitle,
    flowEnabled: row.flowEnabled,
    flow: parsedFlow,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function updateLineSettings(input: {
  isChatOnline: boolean;
  whatsappPhone: string;
  whatsappMessage: string;
  welcomeTitle?: string;
  welcomeSubtitle?: string;
  updatedBy: string;
}): Promise<PublicChatConfig> {
  await getPublicChatConfig();

  const updated = await db
    .update(empresaChatSettings)
    .set({
      isChatOnline: Boolean(input.isChatOnline),
      whatsappPhone: sanitizeWhatsappPhone(input.whatsappPhone),
      whatsappMessage:
        clampSingleLine(input.whatsappMessage, 300) ||
        'Hola La Fundación ULEP, me gustaría recibir información.',
      welcomeTitle: clampSingleLine(input.welcomeTitle || 'Chat en línea', 60) || 'Chat en línea',
      welcomeSubtitle:
        clampSingleLine(input.welcomeSubtitle || 'La Fundación ULEP', 80) || 'La Fundación ULEP',
      updatedBy: clampSingleLine(input.updatedBy, 80),
      updatedAt: new Date(),
    })
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .returning();

  return mapSettingsRow(updated[0]);
}

export async function updateChatFlowSettings(input: {
  flowEnabled: boolean;
  flow: unknown;
  updatedBy: string;
}): Promise<PublicChatConfig> {
  await getPublicChatConfig();
  const cleanFlow = sanitizeFlowDefinition(input.flow);

  const updated = await db
    .update(empresaChatSettings)
    .set({
      flowEnabled: Boolean(input.flowEnabled),
      flowJson: JSON.stringify(cleanFlow),
      updatedBy: clampSingleLine(input.updatedBy, 80),
      updatedAt: new Date(),
    })
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .returning();

  return mapSettingsRow(updated[0]);
}

export async function getSavedFlowsCatalog(): Promise<{
  flows: SavedChatFlow[];
  whatsappPhone: string;
  whatsappMessage: string;
}> {
  await getPublicChatConfig();
  const rows = await db
    .select()
    .from(empresaChatSettings)
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      flows: [
        {
          id: 'flow_principal',
          name: 'Flujo principal de atención',
          description: 'Bienvenida y rutas rápidas para visitantes de La Fundación ULEP.',
          isActive: true,
          flow: DEFAULT_CHAT_FLOW,
          updatedAt: new Date().toISOString(),
        },
      ],
      whatsappPhone: '573169008561',
      whatsappMessage: 'Hola La Fundación ULEP, me gustaría recibir información.',
    };
  }

  let parsedFlows: SavedChatFlow[] = [];
  try {
    parsedFlows = sanitizeSavedFlowsCatalog(JSON.parse(row.flowsJson));
  } catch {
    parsedFlows = [];
  }

  if (parsedFlows.length === 0) {
    let legacyFlow = DEFAULT_CHAT_FLOW;
    try {
      legacyFlow = sanitizeFlowDefinition(JSON.parse(row.flowJson));
    } catch {
      legacyFlow = DEFAULT_CHAT_FLOW;
    }
    parsedFlows = [
      {
        id: 'flow_principal',
        name: 'Flujo principal de atención',
        description: 'Bienvenida y rutas rápidas para visitantes de La Fundación ULEP.',
        isActive: row.flowEnabled,
        flow: legacyFlow,
        updatedAt: row.updatedAt.toISOString(),
      },
    ];
  }

  return {
    flows: parsedFlows,
    whatsappPhone: row.whatsappPhone,
    whatsappMessage: row.whatsappMessage,
  };
}

export async function saveSavedFlowsCatalog(input: {
  flows: unknown;
  updatedBy: string;
}): Promise<{ flows: SavedChatFlow[]; config: PublicChatConfig }> {
  await getPublicChatConfig();
  const cleanFlows = sanitizeSavedFlowsCatalog(input.flows);
  const activeFlow = cleanFlows.find((f) => f.isActive) ?? null;

  const updated = await db
    .update(empresaChatSettings)
    .set({
      flowsJson: JSON.stringify(cleanFlows),
      flowEnabled: Boolean(activeFlow),
      flowJson: JSON.stringify(activeFlow ? activeFlow.flow : DEFAULT_CHAT_FLOW),
      updatedBy: clampSingleLine(input.updatedBy, 80),
      updatedAt: new Date(),
    })
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .returning();

  return {
    flows: cleanFlows,
    config: mapSettingsRow(updated[0]),
  };
}

export async function getChatShortcuts(): Promise<ChatQuickShortcut[]> {
  await getPublicChatConfig();
  const rows = await db
    .select({ shortcutsJson: empresaChatSettings.shortcutsJson })
    .from(empresaChatSettings)
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY))
    .limit(1);

  const rawStr = rows[0]?.shortcutsJson;
  if (!rawStr || rawStr === '[]') {
    return DEFAULT_CHAT_SHORTCUTS;
  }

  try {
    const parsed = JSON.parse(rawStr);
    if (Array.isArray(parsed) && parsed.length === 0) {
      return [];
    }
    return sanitizeChatShortcuts(parsed);
  } catch {
    return DEFAULT_CHAT_SHORTCUTS;
  }
}

export async function saveChatShortcuts(input: {
  shortcuts: unknown;
  updatedBy: string;
}): Promise<ChatQuickShortcut[]> {
  await getPublicChatConfig();
  const cleanShortcuts = sanitizeChatShortcuts(input.shortcuts);

  await db
    .update(empresaChatSettings)
    .set({
      shortcutsJson: JSON.stringify(cleanShortcuts),
      updatedBy: clampSingleLine(input.updatedBy, 80),
      updatedAt: new Date(),
    })
    .where(eq(empresaChatSettings.slotKey, GLOBAL_SETTINGS_KEY));

  return cleanShortcuts;
}

export async function getLineStats(): Promise<EmpresaLineStats> {
  const rows = await db
    .select({
      status: empresaChatSessions.status,
      unreadByCompany: empresaChatSessions.unreadByCompany,
    })
    .from(empresaChatSessions);

  let openSessions = 0;
  let totalUnread = 0;
  for (const r of rows) {
    if (r.status === 'OPEN') openSessions += 1;
    totalUnread += r.unreadByCompany;
  }

  return {
    totalSessions: rows.length,
    openSessions,
    totalUnread,
  };
}

// ============================================================================
// CHAT SESSIONS & MESSAGES
// ============================================================================

export async function createChatSession(input: {
  visitorName: string;
  topic: string;
  firstMessage: string;
  flowSummary?: string;
}): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] }> {
  const sessionId = `chat_${crypto.randomBytes(18).toString('base64url')}`;
  const visitorName = clampSingleLine(input.visitorName, 100) || 'Visitante';
  const topic = clampSingleLine(input.topic, 80) || 'Información general';
  const firstMessage = clampMultiline(input.firstMessage, 1000);
  const flowSummary = clampMultiline(input.flowSummary ?? '', 500);

  const now = new Date();
  const insertedSessions = await db
    .insert(empresaChatSessions)
    .values({
      sessionId,
      visitorName,
      topic,
      status: 'OPEN',
      lastMessageText: clampSingleLine(firstMessage, 500),
      lastMessageSender: 'visitor',
      unreadByCompany: 1,
      unreadByVisitor: 0,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const messagesToInsert: Array<typeof empresaChatMessages.$inferInsert> = [];
  if (flowSummary) {
    messagesToInsert.push({
      sessionId,
      sender: 'bot',
      senderName: 'Flujo automático',
      text: flowSummary,
      createdAt: now,
    });
  }
  messagesToInsert.push({
    sessionId,
    sender: 'visitor',
    senderName: visitorName,
    text: firstMessage,
    createdAt: new Date(now.getTime() + 1),
  });

  const insertedMessages = await db
    .insert(empresaChatMessages)
    .values(messagesToInsert)
    .returning();

  return {
    session: serializeSession(insertedSessions[0]),
    messages: insertedMessages.map(serializeMessage),
  };
}

export async function getChatSessionWithMessages(
  sessionId: string,
  includePrivate = false
): Promise<{ session: EmpresaChatSessionDTO; messages: EmpresaChatMessageDTO[] } | null> {
  const sessionRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .limit(1);

  if (!sessionRows[0]) return null;

  const messageRows = await db
    .select()
    .from(empresaChatMessages)
    .where(eq(empresaChatMessages.sessionId, sessionId))
    .orderBy(asc(empresaChatMessages.createdAt), asc(empresaChatMessages.id));

  return {
    session: serializeSession(sessionRows[0], includePrivate),
    messages: messageRows.map(serializeMessage),
  };
}

export async function listAllChatSessions(): Promise<EmpresaChatSessionDTO[]> {
  const rows = await db
    .select()
    .from(empresaChatSessions)
    .orderBy(desc(empresaChatSessions.updatedAt), desc(empresaChatSessions.id))
    .limit(150);
  return rows.map((row) => serializeSession(row, true));
}

export async function appendVisitorMessage(input: {
  sessionId: string;
  visitorName?: string;
  text: string;
}): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO } | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing || existing.status !== 'OPEN') return null;

  const text = clampMultiline(input.text, 1000);
  if (!text) return null;

  const senderName = clampSingleLine(input.visitorName || existing.visitorName, 100);
  const now = new Date();

  const insertedMsg = await db
    .insert(empresaChatMessages)
    .values({
      sessionId: input.sessionId,
      sender: 'visitor',
      senderName,
      text,
      createdAt: now,
    })
    .returning();

  const updatedSession = await db
    .update(empresaChatSessions)
    .set({
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'visitor',
      unreadByCompany: Math.min(10000, existing.unreadByCompany + 1),
      unreadByVisitor: 0,
      updatedAt: now,
    })
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .returning();

  return {
    session: serializeSession(updatedSession[0]),
    message: serializeMessage(insertedMsg[0]),
  };
}

export async function appendCompanyReply(input: {
  sessionId: string;
  senderName: string;
  text: string;
}): Promise<{ session: EmpresaChatSessionDTO; message: EmpresaChatMessageDTO } | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) return null;

  const text = clampMultiline(input.text, 1000);
  if (!text) return null;

  const senderName = clampSingleLine(input.senderName || 'La Fundación ULEP', 100);
  const now = new Date();

  const insertedMsg = await db
    .insert(empresaChatMessages)
    .values({
      sessionId: input.sessionId,
      sender: 'company',
      senderName,
      text,
      createdAt: now,
    })
    .returning();

  const updatedSession = await db
    .update(empresaChatSessions)
    .set({
      status: 'OPEN',
      lastMessageText: clampSingleLine(text, 500),
      lastMessageSender: 'company',
      unreadByCompany: 0,
      unreadByVisitor: Math.min(10000, existing.unreadByVisitor + 1),
      updatedAt: now,
    })
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .returning();

  return {
    session: serializeSession(updatedSession[0]),
    message: serializeMessage(insertedMsg[0]),
  };
}

export async function markSessionRead(
  sessionId: string,
  reader: 'company' | 'visitor'
): Promise<EmpresaChatSessionDTO | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .limit(1);
  if (!existingRows[0]) return null;

  const updated = await db
    .update(empresaChatSessions)
    .set(
      reader === 'company'
        ? { unreadByCompany: 0 }
        : { unreadByVisitor: 0 }
    )
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .returning();

  return updated[0] ? serializeSession(updated[0]) : null;
}

export async function setSessionStatus(
  sessionId: string,
  status: ChatSessionStatus
): Promise<EmpresaChatSessionDTO | null> {
  const updated = await db
    .update(empresaChatSessions)
    .set({
      status,
      updatedAt: new Date(),
    })
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .returning();

  return updated[0] ? serializeSession(updated[0]) : null;
}

export async function deleteChatSessionById(sessionId: string): Promise<boolean> {
  const deleted = await db
    .delete(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .returning({ sessionId: empresaChatSessions.sessionId });
  return deleted.length > 0;
}

export async function updateSessionContact(
  sessionId: string,
  rawContact: Partial<VisitorContactInfo>
): Promise<EmpresaChatSessionDTO | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return null;

  const fullName =
    clampSingleLine(rawContact.fullName ?? existing.visitorName, 120) || existing.visitorName;
  const cleanContact: VisitorContactInfo = {
    fullName,
    documentId: clampSingleLine(rawContact.documentId ?? '', 40),
    phone: clampSingleLine(rawContact.phone ?? '', 40),
    email: clampSingleLine(rawContact.email ?? '', 120),
    city: clampSingleLine(rawContact.city ?? '', 80),
    personType: clampSingleLine(rawContact.personType ?? 'Persona', 40) || 'Persona',
    observations: clampMultiline(rawContact.observations ?? '', 600),
  };

  const updated = await db
    .update(empresaChatSessions)
    .set({
      visitorName: fullName,
      contactJson: JSON.stringify(cleanContact),
    })
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .returning();

  return updated[0] ? serializeSession(updated[0], true) : null;
}

export async function addSessionInternalNote(input: {
  sessionId: string;
  authorName: string;
  authorUsername: string;
  text: string;
}): Promise<{ session: EmpresaChatSessionDTO; note: InternalChatNote } | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return null;

  const text = clampMultiline(input.text, 1000);
  if (!text) return null;

  const currentNotes = parseInternalNotes(existing.internalNotesJson);
  const newNote: InternalChatNote = {
    id: `note_${crypto.randomBytes(8).toString('hex')}`,
    authorName: clampSingleLine(input.authorName || 'Equipo ULEP', 100),
    authorUsername: clampSingleLine(input.authorUsername || '', 60),
    text,
    createdAt: new Date().toISOString(),
  };

  const nextNotes = [...currentNotes.slice(-99), newNote];
  const updated = await db
    .update(empresaChatSessions)
    .set({
      internalNotesJson: JSON.stringify(nextNotes),
    })
    .where(eq(empresaChatSessions.sessionId, input.sessionId))
    .returning();

  return updated[0] ? { session: serializeSession(updated[0], true), note: newNote } : null;
}

export async function deleteSessionInternalNote(
  sessionId: string,
  noteId: string
): Promise<EmpresaChatSessionDTO | null> {
  const existingRows = await db
    .select()
    .from(empresaChatSessions)
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return null;

  const currentNotes = parseInternalNotes(existing.internalNotesJson);
  const nextNotes = currentNotes.filter((n) => n.id !== noteId);

  const updated = await db
    .update(empresaChatSessions)
    .set({
      internalNotesJson: JSON.stringify(nextNotes),
    })
    .where(eq(empresaChatSessions.sessionId, sessionId))
    .returning();

  return updated[0] ? serializeSession(updated[0], true) : null;
}
