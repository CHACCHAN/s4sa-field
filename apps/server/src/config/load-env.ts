import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    if (line.startsWith("export ")) {
      line = line.slice("export ".length).trim();
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!key) {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (value.length >= 2) {
      const first = value[0];
      const last = value[value.length - 1];
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        value = value.slice(1, -1);
      }
    }

    result[key] = value;
  }

  return result;
}

function readInitialOsEnvKeys(): Set<string> | null {
  try {
    const raw = readFileSync("/proc/self/environ", "utf8");
    const keys = new Set<string>();
    for (const entry of raw.split("\0")) {
      if (!entry) continue;
      const eqIndex = entry.indexOf("=");
      if (eqIndex > 0) {
        keys.add(entry.slice(0, eqIndex));
      }
    }
    return keys;
  } catch {
    return null;
  }
}

export function loadRootEnv(overridePath?: string): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = overridePath
    ? [resolve(overridePath)]
    : [resolve(currentDir, "../../../../.env"), resolve(process.cwd(), "../../.env")];

  const envPath = candidates.find((candidate) => existsSync(candidate));
  if (!envPath) {
    return;
  }

  const content = readFileSync(envPath, "utf8");
  const parsed = parseEnvFile(content);
  const initialOsKeys = readInitialOsEnvKeys();

  for (const [key, value] of Object.entries(parsed)) {
    const shouldSet = initialOsKeys ? !initialOsKeys.has(key) : process.env[key] === undefined;
    if (shouldSet) {
      process.env[key] = value;
    }
  }
}
