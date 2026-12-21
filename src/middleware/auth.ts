import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { isSqlConfigured } from '../db/index.ts';
import { getOrCreateUser, PRIMARY_ADMIN_EMAIL } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  adminActor?: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

async function verifySupabaseAdminAccessToken(
  token: string
): Promise<{ id: string; email: string } | null> {
  const rawUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const apiKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!rawUrl || !apiKey) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const res = await fetch(`${parsed.origin}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const user = (await res.json().catch(() => null)) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
    } | null;
    const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
    const confirmed = Boolean(user?.email_confirmed_at || user?.confirmed_at);
    if (user?.id && confirmed && email === PRIMARY_ADMIN_EMAIL) {
      return { id: user.id, email };
    }
    return null;
  } catch {
    return null;
  }
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'No autorizado: token faltante.' });
    return;
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    if (decodedToken.email && isSqlConfigured) {
      await getOrCreateUser(decodedToken.uid, decodedToken.email).catch((err) => {
        console.warn('Optional SQL user sync skipped:', err);
      });
    }
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'No autorizado: token inválido.' });
  }
};

export function createAdminGuard(isValidSessionToken: (token: string) => boolean) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Acceso restringido. Inicia sesión para continuar.' });
      return;
    }

    // 1. Accept verified server-issued admin session token (from /api/admin/login or /api/admin/setup)
    if (isValidSessionToken(token)) {
      req.adminActor = 'admin-panel';
      next();
      return;
    }

    // 2. Accept a verified Firebase ID token belonging to the primary administrator
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      const email = decodedToken.email?.trim().toLowerCase() ?? '';
      if (decodedToken.email_verified === true && email === PRIMARY_ADMIN_EMAIL) {
        req.user = decodedToken;
        req.adminActor = decodedToken.uid;
        if (isSqlConfigured) {
          await getOrCreateUser(decodedToken.uid, email).catch((err) => {
            console.warn('Optional SQL admin user sync skipped:', err);
          });
        }
        next();
        return;
      }
      res.status(403).json({ error: 'Esta cuenta no cuenta con permisos administrativos.' });
      return;
    } catch {
      // Not a valid Firebase ID token; try Supabase Auth JWT below
    }

    // 3. Accept a verified Supabase Auth access token belonging to the primary administrator
    const sbAdmin = await verifySupabaseAdminAccessToken(token);
    if (sbAdmin) {
      req.adminActor = sbAdmin.email;
      next();
      return;
    }

    res.status(401).json({ error: 'Sesión expirada o no autorizada. Vuelve a iniciar sesión.' });
  };
}
