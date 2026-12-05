import { Pool } from "pg";
import type { PoolClient } from "pg";

const runtime = globalThis as typeof globalThis & { pixelEarthPool?: Pool };

export function databasePool() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;
  if (!runtime.pixelEarthPool) {
    runtime.pixelEarthPool = new Pool({ connectionString, connectionTimeoutMillis: 3500, statement_timeout: 10_000 });
    runtime.pixelEarthPool.on("error", (error) => console.error("Pixel Earth database pool error", "code" in error ? error.code : error.name));
  }
  return runtime.pixelEarthPool;
}

export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
