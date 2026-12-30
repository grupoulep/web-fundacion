import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  addSessionInternalNote,
  appendCompanyReply,
  appendVisitorMessage,
  authenticateEmpresaUser,
  claimPrimaryEmpresaOwner,
  countEmpresaChatUsers,
  createChatSession,
  createEmpresaOperator,
  deleteChatSessionById,
  deleteEmpresaOperator,
  deleteSessionInternalNote,
  getChatSessionWithMessages,
  getChatShortcuts,
  getEmpresaUserById,
  getLineStats,
  getPublicChatConfig,
  getSavedFlowsCatalog,
  isEmpresaChatUsingFallback,
  isValidUsername,
  listAllChatSessions,
  listEmpresaUsers,
  markSessionRead,
  normalizeUsername,
  saveChatShortcuts,
  saveSavedFlowsCatalog,
  setSessionStatus,
  updateChatFlowSettings,
  updateEmpresaOperator,
  updateLineSettings,
  updateSessionContact,
} from '../db/empresaChat.ts';
import type {
  EmpresaOperatorProfile,
  EmpresaPermissions,
} from '../types/empresaChat.ts';
import {
  notifyActivityInBackground,
  shouldNotifyChatFollowup,
} from './resendNotifier.ts';

const SESSION_ID_REGEX = /^chat_[A-Za-z0-9_-]{18,64}$/;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const SSE_TICKET_TTL_MS = 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 15;

interface EmpresaAuthRequest extends Request {
  empresaUser?: EmpresaOperatorProfile;
  empresaToken?: string;
}

// Stateless HMAC signing key derived from stable server secrets so tokens stay valid
// across multiple Cloud Run instances and container restarts.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getTokenSigningKey(): Buffer {
  const seed =
    process.env.EMPRESA_SESSION_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.EMPRESA_CHAT_PASSWORD?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.SQL_PASSWORD?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.BOLD_SECRET_KEY?.trim() ||
    process.env.BOLD_WEBHOOK_SECRET?.trim() ||
    '';
  if (!seed) return EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash('sha256').update(`ulep-empresa-token-v1:${seed}`, 'utf8').digest();
}

function signPayload(payloadObj: Record<string, unknown>): string {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(payloadB64, 'utf8')
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedPayload<T extends Record<string, unknown>>(token: string): T | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(payloadB64, 'utf8')
    .digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

const revokedTokenDigests = new Map<string, number>();
const loginRateMap = new Map<string, { count: number; resetAt: number }>();

// Real-time SSE subscriber registries
const publicClients = new Set<{ res: Response; sessionId: string | null }>();
const companyClients = new Set<{ res: Response; userId: number | 'env-owner' }>();

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function tokenDigest(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [digest, exp] of revokedTokenDigests.entries()) {
    if (exp <= now) revokedTokenDigests.delete(digest);
  }
}

const DEFAULT_PANEL_USERNAME = (process.env.DEFAULT_PANEL_USER || '902050377').trim();
const DEFAULT_PANEL_PASSWORD = (process.env.DEFAULT_PANEL_PASS || '902050377').trim();

function getEnvOwnerCredentials(): { username: string; password: string; source: 'empresa' | 'admin' } | null {
  const eu = process.env.EMPRESA_CHAT_USERNAME?.trim() || '';
  const ep = process.env.EMPRESA_CHAT_PASSWORD?.trim() || '';
  if (eu && ep) return { username: eu, password: ep, source: 'empresa' };

  const au = process.env.ADMIN_USERNAME?.trim() || '';
  const ap = process.env.ADMIN_PASSWORD?.trim() || '';
  if (au && ap) return { username: au, password: ap, source: 'admin' };

  if (DEFAULT_PANEL_USERNAME && DEFAULT_PANEL_PASSWORD) {
    return {
      username: DEFAULT_PANEL_USERNAME,
      password: DEFAULT_PANEL_PASSWORD,
      source: 'admin',
    };
  }

  return null;
}

function buildEnvOwnerProfile(username: string): EmpresaOperatorProfile {
  const now = new Date().toISOString();
  return {
    id: 0,
    username: normalizeUsername(username),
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

function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const rec = loginRateMap.get(ip);
  if (!rec || rec.resetAt <= now) {
    loginRateMap.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (rec.count >= MAX_LOGIN_ATTEMPTS) return false;
  rec.count += 1;
  return true;
}

function extractBearer(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

function issueEmpresaToken(
  userId: number | 'env-owner',
  profile: Pick<
    EmpresaOperatorProfile,
    'username' | 'displayName' | 'isOwner' | 'permLinea' | 'permChat' | 'permFlujos' | 'permConfig' | 'updatedAt'
  >
): string {
  return signPayload({
    k: 'auth',
    uid: userId,
    u: normalizeUsername(profile.username),
    dn: profile.displayName,
    own: profile.isOwner ? 1 : 0,
    p: [
      profile.permLinea ? 1 : 0,
      profile.permChat ? 1 : 0,
      profile.permFlujos ? 1 : 0,
      profile.permConfig ? 1 : 0,
    ],
    v: userId === 'env-owner' ? '' : profile.updatedAt,
    exp: Date.now() + TOKEN_TTL_MS,
  });
}

function issueSseTicket(userId: number | 'env-owner'): string {
  return signPayload({
    k: 'sse',
    uid: userId,
    exp: Date.now() + SSE_TICKET_TTL_MS,
  });
}

function revokeUserSessions(userId: number): void {
  for (const client of companyClients) {
    if (client.userId === userId) {
      try {
        client.res.end();
      } catch {
        // Ignore already-closed stream
      }
      companyClients.delete(client);
    }
  }
}

async function resolveUserFromToken(token: string): Promise<EmpresaOperatorProfile | null> {
  pruneRevokedTokens();
  if (revokedTokenDigests.has(tokenDigest(token))) return null;

  const claims = verifySignedPayload<{
    k?: string;
    uid?: number | 'env-owner';
    u?: string;
    dn?: string;
    own?: number;
    p?: number[];
    v?: string;
    exp: number;
  }>(token);
  if (!claims || claims.k !== 'auth') return null;

  if (claims.uid === 'env-owner') {
    const envCreds = getEnvOwnerCredentials();
    if (!envCreds) return null;
    return buildEnvOwnerProfile(envCreds.username);
  }

  if (typeof claims.uid !== 'number' || !Number.isInteger(claims.uid) || claims.uid <= 0) {
    return null;
  }

  const user = await getEmpresaUserById(claims.uid);
  if (user) {
    if (!user.isActive) return null;
    if (claims.v && user.updatedAt !== claims.v) {
      // Password or permissions changed after token issuance
      return null;
    }
    return user;
  }

  // In non-SQL fallback mode on multi-instance hosts, a fresh instance may not yet
  // hold the local fallback file; honor the cryptographically verified HMAC claims.
  if (isEmpresaChatUsingFallback() && typeof claims.u === 'string' && claims.u.trim()) {
    const perms = Array.isArray(claims.p) ? claims.p : [];
    const now = new Date().toISOString();
    return {
      id: claims.uid,
      username: normalizeUsername(claims.u),
      displayName: typeof claims.dn === 'string' && claims.dn.trim() ? claims.dn : claims.u,
      isOwner: claims.own === 1,
      isActive: true,
      permLinea: claims.own === 1 || perms[0] === 1,
      permChat: claims.own === 1 || perms[1] === 1,
      permFlujos: claims.own === 1 || perms[2] === 1,
      permConfig: claims.own === 1 || perms[3] === 1,
      createdAt: claims.v || now,
      updatedAt: claims.v || now,
    };
  }

  return null;
}

function writeSseEvent(res: Response, eventName: string, payload: unknown): void {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // Ignore write failure on closed socket
  }
}

function broadcastConfigUpdated(config: unknown): void {
  for (const client of publicClients) {
    writeSseEvent(client.res, 'config_updated', config);
  }
  for (const client of companyClients) {
    writeSseEvent(client.res, 'config_updated', config);
  }
}

function broadcastChatEvent(
  eventName: string,
  sessionId: string,
  payload: unknown
): void {
  for (const client of companyClients) {
    writeSseEvent(client.res, eventName, payload);
  }
  for (const client of publicClients) {
    if (client.sessionId === sessionId) {
      writeSseEvent(client.res, eventName, payload);
    }
  }
}

function broadcastCompanyOnlyEvent(eventName: string, payload: unknown): void {
  for (const client of companyClients) {
    writeSseEvent(client.res, eventName, payload);
  }
}

export function createEmpresaChatRouter() {
  const router = express.Router();

  const requireEmpresaAuth = async (
    req: EmpresaAuthRequest,
    res: Response,
    next: NextFunction
  ) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Debes iniciar sesión en Modo Empresa.' });
      return;
    }
    const user = await resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Tu sesión expiró o tu cuenta fue desactivada.' });
      return;
    }
    req.empresaUser = user;
    req.empresaToken = token;
    next();
  };

  const requirePermission = (perm: keyof EmpresaPermissions) => {
    return (req: EmpresaAuthRequest, res: Response, next: NextFunction) => {
      const user = req.empresaUser;
      if (!user || (!user.isOwner && !user[perm])) {
        res.status(403).json({
          error: 'No tienes permiso para acceder a esta sección en Modo Empresa.',
        });
        return;
      }
      next();
    };
  };

  // ==========================================================================
  // PUBLIC VISITOR ENDPOINTS (Line config, WhatsApp fallback, Flows & Chat)
  // ==========================================================================

  router.get('/api/chat/public/config', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const config = await getPublicChatConfig();
      res.json({ config });
    } catch (error) {
      console.error('Failed to load public chat config:', error);
      res.status(500).json({ error: 'No se pudo cargar la configuración del chat.' });
    }
  });

  // Real-time public SSE stream (line online/offline status + optional scoped visitor session)
  router.get('/api/chat/public/stream', (req: Request, res: Response) => {
    const rawSessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    const sessionId = SESSION_ID_REGEX.test(rawSessionId) ? rawSessionId : null;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const entry = { res, sessionId };
    publicClients.add(entry);
    writeSseEvent(res, 'connected', { ok: true });

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      publicClients.delete(entry);
    });
  });

  router.post('/api/chat/public/sessions', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const config = await getPublicChatConfig();
      if (!config.isChatOnline) {
        res.status(409).json({
          error: 'El chat en línea está inactivo en este momento. Puedes escribirnos por WhatsApp.',
        });
        return;
      }

      const visitorName = typeof req.body?.visitorName === 'string' ? req.body.visitorName.trim() : '';
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : 'Información general';
      const firstMessage =
        typeof req.body?.firstMessage === 'string' ? req.body.firstMessage.trim() : '';
      const flowSummary =
        typeof req.body?.flowSummary === 'string' ? req.body.flowSummary.trim() : '';

      if (!visitorName || visitorName.length > 100) {
        res.status(400).json({ error: 'Ingresa tu nombre para iniciar el chat.' });
        return;
      }
      if (!firstMessage || firstMessage.length > 1000) {
        res.status(400).json({ error: 'Escribe un mensaje válido para comenzar.' });
        return;
      }

      const created = await createChatSession({
        visitorName,
        topic,
        firstMessage,
        flowSummary,
      });

      broadcastChatEvent('session_created', created.session.sessionId, created);

      notifyActivityInBackground({
        eventType: 'conversacion',
        title: `Nueva conversación en el chat: ${visitorName}`,
        summary: `${visitorName} inició una conversación en línea sobre "${topic}".`,
        details: [
          { label: 'Visitante', value: visitorName },
          { label: 'Tema', value: topic },
          { label: 'Primer mensaje', value: firstMessage },
          ...(flowSummary ? [{ label: 'Resumen del recorrido / respuestas', value: flowSummary }] : []),
          { label: 'ID de sesión', value: created.session.sessionId },
        ],
        pagePath: '/chat-en-linea',
        dedupeKey: `chat-session:${created.session.sessionId}`,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Failed to create public chat session:', error);
      res.status(500).json({ error: 'No se pudo iniciar la conversación.' });
    }
  });

  router.get('/api/chat/public/sessions/:sessionId', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessionId = String(req.params.sessionId ?? '').trim();
    if (!SESSION_ID_REGEX.test(sessionId)) {
      res.status(400).json({ error: 'Sesión inválida.' });
      return;
    }

    try {
      const data = await getChatSessionWithMessages(sessionId);
      if (!data) {
        res.status(404).json({ error: 'Conversación no encontrada.' });
        return;
      }
      res.json(data);
    } catch (error) {
      console.error('Failed to read public chat session:', error);
      res.status(500).json({ error: 'No se pudo cargar la conversación.' });
    }
  });

  router.post(
    '/api/chat/public/sessions/:sessionId/messages',
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const visitorName =
        typeof req.body?.visitorName === 'string' ? req.body.visitorName.trim() : undefined;

      if (!text || text.length > 1000) {
        res.status(400).json({ error: 'Escribe un mensaje válido.' });
        return;
      }

      try {
        const result = await appendVisitorMessage({ sessionId, visitorName, text });
        if (!result) {
          res.status(409).json({
            error: 'La conversación no existe o ya fue cerrada por el equipo de atención.',
          });
          return;
        }
        broadcastChatEvent('message_created', sessionId, result);

        if (shouldNotifyChatFollowup(sessionId)) {
          const senderLabel = visitorName || result.session?.visitorName || 'Visitante';
          notifyActivityInBackground({
            eventType: 'conversacion',
            title: `Nuevo mensaje en conversación de ${senderLabel}`,
            summary: `${senderLabel} envió un nuevo mensaje en el chat en vivo de la página.`,
            details: [
              { label: 'Visitante', value: senderLabel },
              ...(result.session?.topic ? [{ label: 'Tema', value: result.session.topic }] : []),
              { label: 'Mensaje', value: text },
              { label: 'ID de sesión', value: sessionId },
            ],
            pagePath: '/chat-en-linea',
          });
        }

        res.status(201).json(result);
      } catch (error) {
        console.error('Failed to append visitor chat message:', error);
        res.status(500).json({ error: 'No se pudo enviar tu mensaje.' });
      }
    }
  );

  router.post('/api/chat/public/sessions/:sessionId/read', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessionId = String(req.params.sessionId ?? '').trim();
    if (!SESSION_ID_REGEX.test(sessionId)) {
      res.status(400).json({ error: 'Sesión inválida.' });
      return;
    }

    try {
      const session = await markSessionRead(sessionId, 'visitor');
      if (session) {
        broadcastChatEvent('session_updated', sessionId, { session });
      }
      res.json({ ok: true, session });
    } catch (error) {
      console.error('Failed to mark visitor read:', error);
      res.status(500).json({ error: 'No se pudo actualizar la lectura.' });
    }
  });

  // ==========================================================================
  // MODO EMPRESA AUTHENTICATION (USERNAME & PASSWORD ONLY)
  // ==========================================================================

  router.get('/api/empresa-chat/auth/status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const envCreds = getEnvOwnerCredentials();
      const dbUserCount = await countEmpresaChatUsers();
      const configured = Boolean(envCreds) || dbUserCount > 0;

      const token = extractBearer(req);
      let user: EmpresaOperatorProfile | null = null;
      if (token) {
        try {
          user = await resolveUserFromToken(token);
        } catch {
          user = null;
        }
      }

      res.json({
        configured,
        authenticated: Boolean(user),
        user,
      });
    } catch (error) {
      console.error('Failed to check empresa auth status:', error);
      res.status(500).json({ error: 'No se pudo verificar el acceso a Modo Empresa.' });
    }
  });

  // One-time atomic first-run account claim when neither env vars nor DB users exist
  router.post('/api/empresa-chat/auth/setup', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const envCreds = getEnvOwnerCredentials();
      const existingCount = await countEmpresaChatUsers();
      if (envCreds || existingCount > 0) {
        res.status(409).json({
          error: 'El acceso a Modo Empresa ya está configurado. Inicia sesión con tus credenciales.',
        });
        return;
      }

      const username = normalizeUsername(
        typeof req.body?.username === 'string' ? req.body.username : ''
      );
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : username;
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (!isValidUsername(username)) {
        res.status(400).json({
          error:
            'El usuario debe tener entre 3 y 80 caracteres (letras, números, punto, guion, guion bajo o @).',
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({
          error: 'La contraseña debe tener entre 6 y 128 caracteres.',
        });
        return;
      }

      const owner = await claimPrimaryEmpresaOwner({
        username,
        displayName,
        password,
      });
      if (!owner) {
        res.status(409).json({ error: 'El acceso inicial ya fue configurado.' });
        return;
      }

      const token = issueEmpresaToken(owner.id, owner);
      res.status(201).json({ ok: true, token, user: owner });
    } catch (error) {
      console.error('Empresa setup failed:', error);
      res.status(500).json({ error: 'No se pudo configurar la cuenta principal.' });
    }
  });

  router.post('/api/empresa-chat/auth/login', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = extractClientIp(req);
    if (!checkLoginRateLimit(ip)) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
      });
      return;
    }

    try {
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

      if (!rawUsername || !password || rawUsername.length > 80 || password.length > 128) {
        res.status(400).json({ error: 'Ingresa tu usuario y contraseña.' });
        return;
      }

      // 1. Check dedicated EMPRESA_CHAT env credentials first (always accepted if configured)
      const empresaEnvUser = process.env.EMPRESA_CHAT_USERNAME?.trim() || '';
      const empresaEnvPass = process.env.EMPRESA_CHAT_PASSWORD?.trim() || '';
      if (
        empresaEnvUser &&
        empresaEnvPass &&
        safeEqualStrings(normalizeUsername(rawUsername), normalizeUsername(empresaEnvUser)) &&
        safeEqualStrings(password, empresaEnvPass)
      ) {
        loginRateMap.delete(ip);
        const profile = buildEnvOwnerProfile(empresaEnvUser);
        const token = issueEmpresaToken('env-owner', profile);
        res.json({ ok: true, token, user: profile });
        return;
      }

      // 2. Authenticate against PostgreSQL (or server fallback store)
      const dbUser = await authenticateEmpresaUser(rawUsername, password);
      if (dbUser) {
        loginRateMap.delete(ip);
        const token = issueEmpresaToken(dbUser.id, dbUser);
        res.json({ ok: true, token, user: dbUser });
        return;
      }

      // 3. Fallback to ADMIN_USERNAME / ADMIN_PASSWORD (or default panel access 902050377) when EMPRESA_CHAT_* is not explicitly set
      const adminEnvUser = process.env.ADMIN_USERNAME?.trim() || '';
      const adminEnvPass = process.env.ADMIN_PASSWORD?.trim() || '';
      if (
        !empresaEnvUser &&
        !empresaEnvPass &&
        adminEnvUser &&
        adminEnvPass &&
        safeEqualStrings(normalizeUsername(rawUsername), normalizeUsername(adminEnvUser)) &&
        safeEqualStrings(password, adminEnvPass)
      ) {
        loginRateMap.delete(ip);
        const profile = buildEnvOwnerProfile(adminEnvUser);
        const token = issueEmpresaToken('env-owner', profile);
        res.json({ ok: true, token, user: profile });
        return;
      }

      if (
        !empresaEnvUser &&
        !empresaEnvPass &&
        !adminEnvUser &&
        !adminEnvPass &&
        safeEqualStrings(normalizeUsername(rawUsername), normalizeUsername(DEFAULT_PANEL_USERNAME)) &&
        safeEqualStrings(password, DEFAULT_PANEL_PASSWORD)
      ) {
        loginRateMap.delete(ip);
        const profile = buildEnvOwnerProfile(DEFAULT_PANEL_USERNAME);
        const token = issueEmpresaToken('env-owner', profile);
        res.json({ ok: true, token, user: profile });
        return;
      }

      res.status(401).json({ error: 'Usuario o contraseña incorrectos, o cuenta desactivada.' });
    } catch (error) {
      console.error('Empresa login failed:', error);
      res.status(500).json({ error: 'No se pudo verificar el acceso en este momento.' });
    }
  });

  router.post('/api/empresa-chat/auth/logout', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearer(req);
    if (token) {
      pruneRevokedTokens();
      revokedTokenDigests.set(tokenDigest(token), Date.now() + TOKEN_TTL_MS);
    }
    res.json({ ok: true });
  });

  // Short-lived signed SSE ticket so Bearer tokens never appear in URLs and work across instances
  router.post(
    '/api/empresa-chat/events-ticket',
    requireEmpresaAuth,
    (req: EmpresaAuthRequest, res: Response) => {
      const userId = req.empresaUser!.id === 0 ? 'env-owner' : req.empresaUser!.id;
      const ticket = issueSseTicket(userId);
      res.json({ ticket });
    }
  );

  router.get('/api/empresa-chat/events', (req: Request, res: Response) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    const record = ticket
      ? verifySignedPayload<{ k?: string; uid?: number | 'env-owner'; exp: number }>(ticket)
      : null;
    if (!record || record.k !== 'sse' || (record.uid !== 'env-owner' && typeof record.uid !== 'number')) {
      res.status(401).json({ error: 'Ticket de conexión inválido o expirado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const entry = { res, userId: record.uid };
    companyClients.add(entry);
    writeSseEvent(res, 'connected', { ok: true });

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      companyClients.delete(entry);
    });
  });

  // ==========================================================================
  // PANEL 1: LÍNEA (Activate public chat vs WhatsApp redirect fallback)
  // ==========================================================================

  router.get(
    '/api/empresa-chat/line',
    requireEmpresaAuth,
    requirePermission('permLinea'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const [config, stats] = await Promise.all([getPublicChatConfig(), getLineStats()]);
        res.json({ config, stats });
      } catch (error) {
        console.error('Failed to load line settings:', error);
        res.status(500).json({ error: 'No se pudo cargar el estado de la línea.' });
      }
    }
  );

  router.put(
    '/api/empresa-chat/line',
    requireEmpresaAuth,
    requirePermission('permLinea'),
    async (req: EmpresaAuthRequest, res: Response) => {
      try {
        const isChatOnline = Boolean(req.body?.isChatOnline);
        const whatsappPhone =
          typeof req.body?.whatsappPhone === 'string' ? req.body.whatsappPhone : '';
        const whatsappMessage =
          typeof req.body?.whatsappMessage === 'string' ? req.body.whatsappMessage : '';
        const welcomeTitle =
          typeof req.body?.welcomeTitle === 'string' ? req.body.welcomeTitle : undefined;
        const welcomeSubtitle =
          typeof req.body?.welcomeSubtitle === 'string' ? req.body.welcomeSubtitle : undefined;

        const config = await updateLineSettings({
          isChatOnline,
          whatsappPhone,
          whatsappMessage,
          welcomeTitle,
          welcomeSubtitle,
          updatedBy: req.empresaUser!.username,
        });

        broadcastConfigUpdated(config);
        const stats = await getLineStats();
        res.json({ config, stats });
      } catch (error) {
        console.error('Failed to update line settings:', error);
        res.status(500).json({ error: 'No se pudo actualizar la configuración de la línea.' });
      }
    }
  );

  // ==========================================================================
  // PANEL 2: CHAT (Live visitor sessions & operator replies)
  // ==========================================================================

  router.get(
    '/api/empresa-chat/sessions',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const sessions = await listAllChatSessions();
        res.json({ sessions });
      } catch (error) {
        console.error('Failed to list chat sessions:', error);
        res.status(500).json({ error: 'No se pudieron cargar las conversaciones.' });
      }
    }
  );

  router.get(
    '/api/empresa-chat/sessions/:sessionId/messages',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }

      try {
        const data = await getChatSessionWithMessages(sessionId, true);
        if (!data) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        res.json(data);
      } catch (error) {
        console.error('Failed to fetch session messages:', error);
        res.status(500).json({ error: 'No se pudieron cargar los mensajes.' });
      }
    }
  );

  router.post(
    '/api/empresa-chat/sessions/:sessionId/reply',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 1000) {
        res.status(400).json({ error: 'Escribe una respuesta válida.' });
        return;
      }

      try {
        const senderName = req.empresaUser?.displayName
          ? `${req.empresaUser.displayName} · Fundación ULEP`
          : 'Fundación ULEP';
        const result = await appendCompanyReply({ sessionId, senderName, text });
        if (!result) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        broadcastChatEvent('message_created', sessionId, result);
        res.status(201).json(result);
      } catch (error) {
        console.error('Failed to send company reply:', error);
        res.status(500).json({ error: 'No se pudo enviar la respuesta.' });
      }
    }
  );

  router.post(
    '/api/empresa-chat/sessions/:sessionId/read',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }

      try {
        const session = await markSessionRead(sessionId, 'company');
        if (session) {
          broadcastChatEvent('session_updated', sessionId, { session });
        }
        res.json({ ok: true, session });
      } catch (error) {
        console.error('Failed to mark company read:', error);
        res.status(500).json({ error: 'No se pudo marcar como leído.' });
      }
    }
  );

  router.patch(
    '/api/empresa-chat/sessions/:sessionId/status',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }
      const status = req.body?.status === 'CLOSED' ? 'CLOSED' : 'OPEN';

      try {
        const session = await setSessionStatus(sessionId, status);
        if (!session) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        broadcastChatEvent('session_updated', sessionId, { session });
        res.json({ session });
      } catch (error) {
        console.error('Failed to update chat status:', error);
        res.status(500).json({ error: 'No se pudo cambiar el estado del chat.' });
      }
    }
  );

  router.delete(
    '/api/empresa-chat/sessions/:sessionId',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }

      try {
        const deleted = await deleteChatSessionById(sessionId);
        if (deleted) {
          broadcastChatEvent('session_deleted', sessionId, { sessionId });
        }
        res.json({ ok: true });
      } catch (error) {
        console.error('Failed to delete chat session:', error);
        res.status(500).json({ error: 'No se pudo eliminar la conversación.' });
      }
    }
  );

  // Private visitor personal data (Modo Empresa only — never sent to public clients)
  router.put(
    '/api/empresa-chat/sessions/:sessionId/contact',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }

      try {
        const session = await updateSessionContact(sessionId, {
          fullName: typeof req.body?.fullName === 'string' ? req.body.fullName : undefined,
          documentId: typeof req.body?.documentId === 'string' ? req.body.documentId : '',
          phone: typeof req.body?.phone === 'string' ? req.body.phone : '',
          email: typeof req.body?.email === 'string' ? req.body.email : '',
          city: typeof req.body?.city === 'string' ? req.body.city : '',
          personType: typeof req.body?.personType === 'string' ? req.body.personType : 'Persona',
          observations: typeof req.body?.observations === 'string' ? req.body.observations : '',
        });
        if (!session) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        broadcastCompanyOnlyEvent('session_updated', { session });
        res.json({ session });
      } catch (error) {
        console.error('Failed to update contact profile:', error);
        res.status(500).json({ error: 'No se pudieron guardar los datos personales.' });
      }
    }
  );

  // Staff-only internal comments (Modo Empresa only — never exposed publicly)
  router.post(
    '/api/empresa-chat/sessions/:sessionId/notes',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(400).json({ error: 'Sesión inválida.' });
        return;
      }
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 1000) {
        res.status(400).json({ error: 'Escribe un comentario interno válido.' });
        return;
      }

      try {
        const result = await addSessionInternalNote({
          sessionId,
          authorName: req.empresaUser?.displayName || 'Equipo ULEP',
          authorUsername: req.empresaUser?.username || '',
          text,
        });
        if (!result) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        broadcastCompanyOnlyEvent('session_updated', { session: result.session });
        res.status(201).json(result);
      } catch (error) {
        console.error('Failed to add internal note:', error);
        res.status(500).json({ error: 'No se pudo guardar el comentario interno.' });
      }
    }
  );

  router.delete(
    '/api/empresa-chat/sessions/:sessionId/notes/:noteId',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const sessionId = String(req.params.sessionId ?? '').trim();
      const noteId = String(req.params.noteId ?? '').trim();
      if (!SESSION_ID_REGEX.test(sessionId) || !/^note_[a-f0-9]{16}$/.test(noteId)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      try {
        const session = await deleteSessionInternalNote(sessionId, noteId);
        if (!session) {
          res.status(404).json({ error: 'Conversación no encontrada.' });
          return;
        }
        broadcastCompanyOnlyEvent('session_updated', { session });
        res.json({ session });
      } catch (error) {
        console.error('Failed to delete internal note:', error);
        res.status(500).json({ error: 'No se pudo eliminar el comentario interno.' });
      }
    }
  );

  // Team quick-reply shortcuts (/atajos)
  router.get(
    '/api/empresa-chat/shortcuts',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const shortcuts = await getChatShortcuts();
        res.json({ shortcuts });
      } catch (error) {
        console.error('Failed to fetch chat shortcuts:', error);
        res.status(500).json({ error: 'No se pudieron cargar los atajos.' });
      }
    }
  );

  router.put(
    '/api/empresa-chat/shortcuts',
    requireEmpresaAuth,
    requirePermission('permChat'),
    async (req: EmpresaAuthRequest, res: Response) => {
      try {
        const shortcuts = await saveChatShortcuts({
          shortcuts: req.body?.shortcuts,
          updatedBy: req.empresaUser!.username,
        });
        res.json({ shortcuts });
      } catch (error) {
        console.error('Failed to save chat shortcuts:', error);
        res.status(500).json({ error: 'No se pudieron guardar los atajos.' });
      }
    }
  );

  // ==========================================================================
  // PANEL 3: FLUJOS DE CHATS (Named flow cards + single-active enforcement)
  // ==========================================================================

  router.get(
    '/api/empresa-chat/flows',
    requireEmpresaAuth,
    requirePermission('permFlujos'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const data = await getSavedFlowsCatalog();
        res.json(data);
      } catch (error) {
        console.error('Failed to fetch flows catalog:', error);
        res.status(500).json({ error: 'No se pudieron cargar los flujos de conversación.' });
      }
    }
  );

  router.put(
    '/api/empresa-chat/flows',
    requireEmpresaAuth,
    requirePermission('permFlujos'),
    async (req: EmpresaAuthRequest, res: Response) => {
      try {
        const result = await saveSavedFlowsCatalog({
          flows: req.body?.flows,
          updatedBy: req.empresaUser!.username,
        });
        broadcastConfigUpdated(result.config);
        res.json({ flows: result.flows });
      } catch (error) {
        console.error('Failed to save flows catalog:', error);
        res.status(500).json({ error: 'No se pudieron guardar los flujos de conversación.' });
      }
    }
  );

  router.get(
    '/api/empresa-chat/flow',
    requireEmpresaAuth,
    requirePermission('permFlujos'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const config = await getPublicChatConfig();
        res.json({
          flowEnabled: config.flowEnabled,
          flow: config.flow,
          whatsappPhone: config.whatsappPhone,
          whatsappMessage: config.whatsappMessage,
        });
      } catch (error) {
        console.error('Failed to fetch chat flow:', error);
        res.status(500).json({ error: 'No se pudo cargar el flujo de conversaciones.' });
      }
    }
  );

  router.put(
    '/api/empresa-chat/flow',
    requireEmpresaAuth,
    requirePermission('permFlujos'),
    async (req: EmpresaAuthRequest, res: Response) => {
      try {
        const flowEnabled = Boolean(req.body?.flowEnabled);
        const config = await updateChatFlowSettings({
          flowEnabled,
          flow: req.body?.flow,
          updatedBy: req.empresaUser!.username,
        });
        broadcastConfigUpdated(config);
        res.json({
          flowEnabled: config.flowEnabled,
          flow: config.flow,
        });
      } catch (error) {
        console.error('Failed to update chat flow:', error);
        res.status(500).json({ error: 'No se pudo guardar el flujo de conversaciones.' });
      }
    }
  );

  // ==========================================================================
  // PANEL 4: CONFIGURACIÓN (Team users & granular permissions management)
  // ==========================================================================

  router.get(
    '/api/empresa-chat/users',
    requireEmpresaAuth,
    requirePermission('permConfig'),
    async (_req: EmpresaAuthRequest, res: Response) => {
      try {
        const users = await listEmpresaUsers();
        res.json({ users });
      } catch (error) {
        console.error('Failed to list empresa users:', error);
        res.status(500).json({ error: 'No se pudo cargar la lista de usuarios.' });
      }
    }
  );

  router.post(
    '/api/empresa-chat/users',
    requireEmpresaAuth,
    requirePermission('permConfig'),
    async (req: EmpresaAuthRequest, res: Response) => {
      try {
        const username = normalizeUsername(
          typeof req.body?.username === 'string' ? req.body.username : ''
        );
        const displayName =
          typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : username;
        const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

        if (!isValidUsername(username)) {
          res.status(400).json({
            error:
              'Usuario inválido. Usa entre 3 y 50 caracteres (minúsculas, números, punto o guiones).',
          });
          return;
        }
        if (password.length < 6 || password.length > 128) {
          res.status(400).json({
            error: 'La contraseña debe tener entre 6 y 128 caracteres.',
          });
          return;
        }

        const permissions: EmpresaPermissions = {
          permLinea: Boolean(req.body?.permLinea),
          permChat: Boolean(req.body?.permChat),
          permFlujos: Boolean(req.body?.permFlujos),
          permConfig: Boolean(req.body?.permConfig),
        };

        if (
          !permissions.permLinea &&
          !permissions.permChat &&
          !permissions.permFlujos &&
          !permissions.permConfig
        ) {
          res.status(400).json({
            error: 'Asigna al menos un permiso al nuevo usuario.',
          });
          return;
        }

        const user = await createEmpresaOperator({
          username,
          displayName,
          password,
          permissions,
        });

        res.status(201).json({ user });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : '';
        if (/unique|duplicate/i.test(msg)) {
          res.status(409).json({ error: 'Ya existe un usuario con ese nombre de acceso.' });
          return;
        }
        console.error('Failed to create empresa user:', error);
        res.status(500).json({ error: 'No se pudo crear el usuario.' });
      }
    }
  );

  router.patch(
    '/api/empresa-chat/users/:id',
    requireEmpresaAuth,
    requirePermission('permConfig'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const targetId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Identificador de usuario inválido.' });
        return;
      }

      if (req.empresaUser!.id === targetId && req.body?.permConfig === false) {
        res.status(400).json({
          error: 'No puedes quitarte el permiso de Configuración a ti mismo.',
        });
        return;
      }

      const password =
        typeof req.body?.password === 'string' && req.body.password.trim().length > 0
          ? req.body.password.trim()
          : undefined;
      if (password && (password.length < 6 || password.length > 128)) {
        res.status(400).json({
          error: 'La nueva contraseña debe tener entre 6 y 128 caracteres.',
        });
        return;
      }

      try {
        const targetUser = await getEmpresaUserById(targetId);
        if (!targetUser) {
          res.status(404).json({ error: 'Usuario no encontrado.' });
          return;
        }
        if (targetUser.isOwner && !req.empresaUser!.isOwner) {
          res.status(403).json({
            error: 'Solo el administrador principal puede modificar su propia cuenta.',
          });
          return;
        }

        const updated = await updateEmpresaOperator(targetId, {
          displayName:
            typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
          isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
          password,
          permissions: {
            ...(typeof req.body?.permLinea === 'boolean' ? { permLinea: req.body.permLinea } : {}),
            ...(typeof req.body?.permChat === 'boolean' ? { permChat: req.body.permChat } : {}),
            ...(typeof req.body?.permFlujos === 'boolean'
              ? { permFlujos: req.body.permFlujos }
              : {}),
            ...(typeof req.body?.permConfig === 'boolean'
              ? { permConfig: req.body.permConfig }
              : {}),
          },
        });

        if (!updated) {
          res.status(404).json({ error: 'Usuario no encontrado.' });
          return;
        }
        if (!updated.isActive) {
          revokeUserSessions(updated.id);
        }

        res.json({ user: updated });
      } catch (error) {
        console.error('Failed to update empresa user:', error);
        res.status(500).json({ error: 'No se pudo actualizar el usuario.' });
      }
    }
  );

  router.delete(
    '/api/empresa-chat/users/:id',
    requireEmpresaAuth,
    requirePermission('permConfig'),
    async (req: EmpresaAuthRequest, res: Response) => {
      const targetId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      if (req.empresaUser!.id === targetId) {
        res.status(400).json({ error: 'No puedes eliminar tu propia cuenta activa.' });
        return;
      }

      try {
        const deleted = await deleteEmpresaOperator(targetId);
        if (!deleted) {
          res.status(400).json({
            error: 'No se puede eliminar al administrador principal o el usuario no existe.',
          });
          return;
        }
        revokeUserSessions(targetId);
        res.json({ ok: true });
      } catch (error) {
        console.error('Failed to delete empresa user:', error);
        res.status(500).json({ error: 'No se pudo eliminar el usuario.' });
      }
    }
  );

  return router;
}
