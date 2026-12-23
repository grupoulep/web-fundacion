import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isSqlConfigured = Boolean(
  process.env.DATABASE_URL?.trim() || process.env.SQL_HOST?.trim()
);

export const createPool = () => {
  if (!global._postgresPool) {
    const sqlHost = process.env.SQL_HOST?.trim();
    const databaseUrl = process.env.DATABASE_URL?.trim();
    global._postgresPool = sqlHost
      ? new Pool({
          host: sqlHost,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 10,
          connectionTimeoutMillis: 45000,
        })
      : databaseUrl
        ? new Pool({
            connectionString: databaseUrl,
            ssl: /localhost|127\.0\.0\.1/i.test(databaseUrl)
              ? false
              : { rejectUnauthorized: false },
            max: 10,
            connectionTimeoutMillis: 45000,
          })
        : new Pool({
            host: process.env.SQL_HOST,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            max: 10,
            connectionTimeoutMillis: 45000,
          });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
