import { Pool } from "pg";
import type { PoolClient } from "pg";
import { databaseConnectionOptions } from "@/lib/postgres-connection.mjs";

const runtime = globalThis as typeof globalThis & { pixelGlobeRushPool?: Pool };

export function databasePool() {
  const connection = databaseConnectionOptions();
  if (!connection.connectionString) return null;
  if (!runtime.pixelGlobeRushPool) {
    runtime.pixelGlobeRushPool = new Pool({ ...connection, connectionTimeoutMillis: 3500, statement_timeout: 10_000 });
    runtime.pixelGlobeRushPool.on("error", (error) => console.error("Pixel Globe Rush database pool error", "code" in error ? error.code : error.name));
  }
  return runtime.pixelGlobeRushPool;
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
