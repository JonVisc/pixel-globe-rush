export function databaseConnectionOptions() {
  return {
    connectionString: process.env.DATABASE_URL?.trim(),
    ssl: process.env.VERCEL === "1" ? true : undefined
  };
}
