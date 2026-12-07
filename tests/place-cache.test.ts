import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { cachedPlaceAddress } from "@/lib/place-cache";

const database = process.env.TEST_DATABASE_URL;

async function isolatedCache(t: TestContext) {
  const admin = new Pool({ connectionString: database });
  const schema = `pixel_cache_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const options = { connectionString: database, options: `-c search_path=${schema}` };
  const reader = new Pool(options);
  const writer = new Pool(options);
  t.after(async () => {
    await Promise.all([reader.end(), writer.end()]);
    try {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  });
  await writer.query(await readFile(new URL("../db/migrations/005-pixel-place-cache.sql", import.meta.url), "utf8"));
  return { reader, writer };
}

test("one instance refreshes a cold pixel and other instances reuse the saved address", {
  skip: !database && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const { reader, writer } = await isolatedCache(t);
  const key = { index: 621, provider: "hosted" };
  const address = { country: "United States", locality: "San Diego" };
  const started = Promise.withResolvers<void>();
  const allowLookup = Promise.withResolvers<void>();
  let calls = 0;
  const lookup = async () => {
    calls++;
    started.resolve();
    await allowLookup.promise;
    return address;
  };

  const first = cachedPlaceAddress(writer, key, false, lookup);
  await Promise.race([started.promise, first]);
  try {
    assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => cachedPlaceAddress(reader, key, false, async () => {
      calls++;
      return address;
    }))), Array(8).fill(undefined));
    assert.equal(calls, 1);
  } finally {
    allowLookup.resolve();
    await first;
  }
  assert.deepEqual(await cachedPlaceAddress(reader, key, false, lookup), address);
  assert.equal(calls, 1);

  await writer.query("UPDATE pixel_place_cache SET fetched_at = clock_timestamp() - interval '10 years'");
  assert.deepEqual(await cachedPlaceAddress(writer, key, false, lookup), address);
  assert.equal(calls, 1);

  const newKey = { ...key, provider: "another-provider" };
  assert.equal(await cachedPlaceAddress(reader, newKey, false, async () => { throw new Error("Temporary provider outage"); }), undefined);
  assert.equal(await cachedPlaceAddress(writer, newKey, false, lookup), undefined);
  assert.equal(calls, 1);
  await writer.query("UPDATE pixel_place_cache SET refresh_until = clock_timestamp() - interval '1 second'");
  const changed = { locality: "La Jolla" };
  assert.deepEqual(await cachedPlaceAddress(writer, newKey, false, async () => changed), changed);
});

test("public reverse geocoding skips distinct cache misses during an in-flight lookup and the shared cooldown", {
  skip: !database && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const { reader, writer } = await isolatedCache(t);
  const started = Promise.withResolvers<void>();
  const allowLookup = Promise.withResolvers<void>();
  const address = { locality: "Los Angeles" };
  const first = cachedPlaceAddress(writer, { index: 100, provider: "public" }, true, async () => {
    started.resolve();
    await allowLookup.promise;
    return address;
  });
  const second = { index: 101, provider: "public" };
  let calls = 0;
  const lookup = async () => { calls++; return { locality: "Schenectady" }; };
  await Promise.race([started.promise, first]);
  try {
    assert.equal(await cachedPlaceAddress(reader, second, true, lookup), undefined);
  } finally {
    allowLookup.resolve();
    await first;
  }
  assert.equal(await cachedPlaceAddress(reader, second, true, lookup), undefined);
  assert.equal(calls, 0);
  await writer.query("UPDATE pixel_place_cache SET last_attempt_at = clock_timestamp() - interval '2 seconds'");
  assert.deepEqual(await cachedPlaceAddress(reader, second, true, lookup), { locality: "Schenectady" });
  assert.equal(calls, 1);
});
