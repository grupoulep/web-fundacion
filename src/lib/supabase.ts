import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import { resolveSupabaseEdgeFunction } from './apiUrl';

export const SUPABASE_ADMIN_EMAIL = 'grupoulep@gmail.com';

const rawSupabaseUrlInput = (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const rawSupabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

function normalizeSupabaseOrigin(value: string): string {
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' && parsed.hostname) {
      return parsed.origin;
    }
    return '';
  } catch {
    return '';
  }
}

const normalizedSupabaseUrl = normalizeSupabaseOrigin(rawSupabaseUrlInput);

export const isSupabaseConfigured = Boolean(
  normalizedSupabaseUrl && rawSupabaseAnonKey.length >= 20
);

export const supabaseProjectUrl = isSupabaseConfigured ? normalizedSupabaseUrl : '';

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(normalizedSupabaseUrl, rawSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

// Eagerly initialize Supabase client when returning from an OAuth/Magic Link callback
if (typeof window !== 'undefined' && isSupabaseConfigured) {
  const s = window.location.search || '';
  const h = window.location.hash || '';
  if (
    /(?:^|[?&])(code|token_hash|type)=/i.test(s) ||
    /(?:^|[#&])(access_token|refresh_token)=/i.test(h)
  ) {
    void getSupabaseClient();
  }
}

export interface SupabaseAuthProviderStatus {
  reachable: boolean;
  googleEnabled: boolean;
  emailEnabled: boolean;
  error?: string;
}

let cachedAuthProviderStatus: {
  expiresAt: number;
  value: SupabaseAuthProviderStatus;
} | null = null;

export async function getSupabaseAuthProviderStatus(
  forceRefresh = false
): Promise<SupabaseAuthProviderStatus> {
  if (!isSupabaseConfigured) {
    return {
      reachable: false,
      googleEnabled: false,
      emailEnabled: false,
      error: 'Supabase no está configurado en este entorno.',
    };
  }
  if (!forceRefresh && cachedAuthProviderStatus && cachedAuthProviderStatus.expiresAt > Date.now()) {
    return cachedAuthProviderStatus.value;
  }
  try {
    const res = await fetch(`${normalizedSupabaseUrl}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: rawSupabaseAnonKey,
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      const value: SupabaseAuthProviderStatus = {
        reachable: false,
        googleEnabled: false,
        emailEnabled: false,
        error: `Supabase Auth respondió HTTP ${res.status}.`,
      };
      return value;
    }
    const json = (await res.json().catch(() => null)) as {
      external?: Record<string, boolean>;
    } | null;
    const ext = json?.external ?? {};
    const value: SupabaseAuthProviderStatus = {
      reachable: true,
      googleEnabled: ext.google === true,
      emailEnabled: ext.email !== false,
    };
    cachedAuthProviderStatus = {
      expiresAt: Date.now() + 60_000,
      value,
    };
    return value;
  } catch {
    return {
      reachable: false,
      googleEnabled: false,
      emailEnabled: false,
      error:
        'No se pudo conectar con Supabase. Verifica tu conexión a internet y que VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY sean válidos.',
    };
  }
}

export function formatSupabaseAuthError(error: unknown): string {
  const rawMsg =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : '';
  const msg = rawMsg.trim();
  const lower = msg.toLowerCase();

  if (
    lower.includes('unsupported provider') ||
    lower.includes('provider is not enabled')
  ) {
    return 'Google Auth aún no está activado en Supabase (Authentication → Sign In / Providers → Google). Actívalo allí o ingresa usando correo/contraseña o enlace de acceso por correo.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos en Supabase Auth (o tu usuario aún no tiene contraseña asignada: usa "Enviar enlace de acceso al correo").';
  }
  if (lower.includes('email not confirmed')) {
    return 'Tu correo aún no ha sido confirmado en Supabase Auth. Revisa tu bandeja o confirma el usuario en Supabase Dashboard → Authentication → Users.';
  }
  if (lower.includes('signups not allowed')) {
    return `El usuario administrador (${SUPABASE_ADMIN_EMAIL}) aún no existe en Supabase Authentication → Users. Créalo allí con correo y contraseña para habilitar el ingreso.`;
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network')) {
    return 'No hubo respuesta de Supabase. Verifica tu conexión a internet e intenta nuevamente.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('429')) {
    return 'Demasiados intentos seguidos en Supabase Auth. Espera un minuto e intenta de nuevo.';
  }
  return msg || 'No se pudo autenticar con Supabase.';
}

export function isSupabaseAdminUser(user: User | null | undefined): boolean {
  if (!user?.email) return false;
  return user.email.trim().toLowerCase() === SUPABASE_ADMIN_EMAIL.toLowerCase();
}

export async function getVerifiedSupabaseAdminSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error || !data.session || !isSupabaseAdminUser(data.session.user)) {
    return null;
  }
  return data.session;
}

export async function requireVerifiedSupabaseAdmin(): Promise<{
  client: SupabaseClient;
  user: User;
}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase no está configurado en este entorno.');
  }
  const session = await getVerifiedSupabaseAdminSession();
  if (!session) {
    throw new Error(
      `Debes iniciar sesión con la cuenta administradora autorizada (${SUPABASE_ADMIN_EMAIL}) en Supabase.`
    );
  }
  return { client, user: session.user };
}

export async function signInSupabasePanelAccount(
  rawUsername: string,
  rawPassword: string
): Promise<
  | { ok: true; session: Session; user: User }
  | { ok: false; error: string }
> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase no está configurado en este entorno.' };
  }

  const username = rawUsername.trim();
  const password = rawPassword.trim();
  if (!username || !password) {
    return { ok: false, error: 'Ingresa tu usuario y contraseña.' };
  }

  if (username.includes('@') && username.toLowerCase() !== SUPABASE_ADMIN_EMAIL.toLowerCase()) {
    return {
      ok: false,
      error: `Debes iniciar sesión con la cuenta administradora autorizada (${SUPABASE_ADMIN_EMAIL}).`,
    };
  }

  // 1. Try server-verified Edge Function panel login (handles both numeric username and email cleanly)
  const edgeFn = resolveSupabaseEdgeFunction('bold-checkout-config');
  let edgeNetworkOrNotDeployed = !edgeFn;
  if (edgeFn) {
    try {
      const res = await fetch(edgeFn.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: edgeFn.anonKey,
          Authorization: `Bearer ${edgeFn.anonKey}`,
        },
        body: JSON.stringify({
          mode: 'panel_login',
          username,
          password,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        access_token?: string;
        refresh_token?: string;
        error?: string;
      } | null;

      if (res.ok && json?.ok && json.access_token && json.refresh_token) {
        const { data: sessionData, error: sessionErr } = await client.auth.setSession({
          access_token: json.access_token,
          refresh_token: json.refresh_token,
        });
        if (!sessionErr && sessionData.session && isSupabaseAdminUser(sessionData.session.user)) {
          return { ok: true, session: sessionData.session, user: sessionData.session.user };
        }
      }

      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return {
          ok: false,
          error: json?.error || 'Usuario o contraseña incorrectos.',
        };
      }

      // If 404 or 5xx/CODE_NOT_CONFIGURED (old deployed Edge Function version), fall through to Auth
      edgeNetworkOrNotDeployed = true;
    } catch {
      edgeNetworkOrNotDeployed = true;
    }
  }

  // 2. Fallback to direct Supabase Auth password sign-in when Edge Function isn't ready yet
  if (edgeNetworkOrNotDeployed) {
    const emailToUse = username.includes('@') ? username.toLowerCase() : SUPABASE_ADMIN_EMAIL;
    const { data, error } = await client.auth.signInWithPassword({
      email: emailToUse,
      password,
    });
    if (!error && data.session && isSupabaseAdminUser(data.session.user)) {
      return { ok: true, session: data.session, user: data.session.user };
    }
    if (error) {
      return { ok: false, error: formatSupabaseAuthError(error) };
    }
  }

  return { ok: false, error: 'Usuario o contraseña incorrectos.' };
}
