import { Pool, types } from "pg";

// Keep date (OID 1082) and timestamptz (OID 1184) as strings on the wire.
// By default, pg parses these into JS Date objects, which mis-matches our
// downstream row types (ISO strings) and means JSON routes silently re-serialize
// them. Returning strings keeps the DB layer honest about what it hands back.
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1184, (v) => v);

// Reuse a single Pool across hot reloads in dev. Without this, Next's module
// reloader creates a new pool every edit and the Postgres server accumulates
// idle connections until it refuses new ones.
declare global {
  // eslint-disable-next-line no-var
  var __peaPgPool: Pool | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Configure it in .env.local.");
  }
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export const pool: Pool = global.__peaPgPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  global.__peaPgPool = pool;
}

export async function withTx<T>(fn: (client: import("pg").PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
