import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "../../generated/prisma/client";

export type Database = PrismaClient;

export interface DbClient {
  db: PrismaClient;
  pool: Pool;
  close(): Promise<void>;
}

export function createDbClient(databaseUrl: string): DbClient {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });
  const adapter = new PrismaPg(pool);
  const db = new PrismaClient({ adapter });

  return {
    db,
    pool,
    close: async () => {
      await db.$disconnect();
      await pool.end();
    },
  };
}

export async function checkDbHealth(db: PrismaClient): Promise<boolean> {
  try {
    await db.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

const SERVER_ROOT_DIR = fileURLToPath(new URL("../../..", import.meta.url));

export async function runMigrations(databaseUrl: string): Promise<void> {
  const proc = Bun.spawn(["bunx", "prisma", "migrate", "deploy"], {
    cwd: SERVER_ROOT_DIR,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
    },
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    const details = [stderr.trim(), stdout.trim()].filter((s) => s.length > 0).join("\n");
    throw new Error(`Prisma migrate deploy failed (exit ${exitCode}): ${details}`);
  }
}
