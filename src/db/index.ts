import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isSqlConfigured = Boolean(
  process.env.DATABASE_URL?.trim() || process.env.SQL_HOST?.trim()
);

const TRANSIENT_IDLE_DISCONNECT_PATTERN =
  /connection terminated unexpectedly|econnreset|etimedout|epipe|terminating connection due to administrator command/i;
const TRANSIENT_IDLE_SQL_CODES = new Set(['57P01', '57P02', '57P03', '08003', '08006']);

function isExpectedIdleSqlDisconnect(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code.toUpperCase() : '';
  const message = typeof e.message === 'string' ? e.message : '';
  return TRANSIENT_IDLE_SQL_CODES.has(code) || TRANSIENT_IDLE_DISCONNECT_PATTERN.test(message);
}

export const createPool = () => {
  if (!global._postgresPool) {
    const sqlHost = process.env.SQL_HOST?.trim();
    const databaseUrl = process.env.DATABASE_URL?.trim();
    const basePoolOptions = {
      max: 10,
      idleTimeoutMillis: 10000,
      allowExitOnIdle: true,
      connectionTimeoutMillis: 45000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };
    global._postgresPool = sqlHost
      ? new Pool({
          ...basePoolOptions,
          host: sqlHost,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
        })
      : databaseUrl
        ? new Pool({
            ...basePoolOptions,
            connectionString: databaseUrl,
            ssl: /localhost|127\.0\.0\.1/i.test(databaseUrl)
              ? false
              : { rejectUnauthorized: false },
          })
        : new Pool({
            ...basePoolOptions,
            host: process.env.SQL_HOST,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
          });

    global._postgresPool.on('error', (err) => {
      if (isExpectedIdleSqlDisconnect(err)) {
        return;
      }
      console.warn(
        'SQL pool client reset:',
        err instanceof Error ? err.message : String(err)
      );
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
