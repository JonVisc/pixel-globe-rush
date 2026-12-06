import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { loadEnvFile } from "node:process";
import pg from "pg";
import { databaseConnectionOptions } from "../lib/postgres-connection.mjs";

if (existsSync(".env.local")) loadEnvFile(".env.local");
if (existsSync(".env")) loadEnvFile(".env");

const connection = databaseConnectionOptions();
if (!connection.connectionString) {
  console.error("Set DATABASE_URL before running migrations.");
  process.exit(1);
}

const pool = new pg.Pool({ ...connection, connectionTimeoutMillis: 5000 });
const directory = new URL("../db/migrations/", import.meta.url);

try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(148900, 1)");
    await client.query("CREATE TABLE IF NOT EXISTS pixel_schema_migrations (name text PRIMARY KEY)");
    const applied = await client.query("SELECT name FROM pixel_schema_migrations");
    const completed = new Set(applied.rows.map(({ name }) => name));
    const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
    for (const name of files) {
      if (completed.has(name)) continue;
      await client.query(await readFile(new URL(name, directory), "utf8"));
      await client.query("INSERT INTO pixel_schema_migrations (name) VALUES ($1)", [name]);
      console.info(`Applied ${name}`);
    }
    await client.query("COMMIT");
    console.info("Pixel Globe Rush database is up to date.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} catch (error) {
  console.error("Migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
