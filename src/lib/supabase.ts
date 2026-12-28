import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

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
