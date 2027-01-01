import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { WorkspacePaths } from "../types.js";

export const RSI_DIR_NAME = ".rsi";

const IGNORED_DIRS = new Set(["node_modules", ".git", ".rsi", "dist"]);
const UNSAFE_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function nowIso(): string {
  return new Date().toISOString();
}

export function resolveWorkspaceRoot(dirOption?: string): string {
  return path.resolve(dirOption ?? process.cwd());
}

export function getWorkspacePaths(rootDir?: string): WorkspacePaths {
  const resolvedRoot = resolveWorkspaceRoot(rootDir);
  const rsiDir = path.join(resolvedRoot, RSI_DIR_NAME);
  return {
    rootDir: resolvedRoot,
    rsiDir,
    configPath: path.join(rsiDir, "config.json"),
    bestConfigPath: path.join(rsiDir, "best_config.json"),
    defectsPath: path.join(rsiDir, "defects.json"),
    ledgerPath: path.join(rsiDir, "ledger.jsonl"),
    reviewsPath: path.join(rsiDir, "reviews.json"),
    nextGenPatchesPath: path.join(rsiDir, "next_gen_patches.json"),
    lessonsPath: path.join(rsiDir, "LESSONS.md"),
    rsiLogPath: path.join(rsiDir, "RSI_LOG.md"),
  };
}

export function ensureRsiDir(paths: WorkspacePaths): void {
  fs.mkdirSync(paths.rsiDir, { recursive: true });
}

export function isWorkspaceInitialized(paths: WorkspacePaths): boolean {
  return fs.existsSync(paths.configPath);
}

export function assertWorkspaceInitialized(paths: WorkspacePaths): void {
  if (!isWorkspaceInitialized(paths)) {
    throw new Error(
      `RSI workspace not initialized at ${paths.rsiDir}. Run "rsi init" first.`,
    );
  }
}

export function atomicWriteFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomUUID()}`,
  );
  try {
    const fd = fs.openSync(tmpPath, "w");
    try {
      fs.writeFileSync(fd, content, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup failure when surfacing the original write error.
    }
    throw err;
  }
}

export function atomicWriteJson(filePath: string, data: unknown): void {
  atomicWriteFile(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

export function readJson<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, "utf8");
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON in ${filePath}: ${detail}`);
  }
}

export function readJsonIfExists<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return readJson<T>(filePath);
}

export function appendJsonl(filePath: string, entry: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const line = `${JSON.stringify(entry)}\n`;
  fs.appendFileSync(filePath, line, "utf8");
}

export function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const entries: T[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? "";
    if (line.length === 0) {
      continue;
    }
    try {
      entries.push(JSON.parse(line) as T);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSONL in ${filePath} at line ${i + 1}: ${detail}`);
    }
  }
  return entries;
}

export function computeFileSha256(filePath: string): string {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function toPosixRelative(rootDir: string, targetPath: string): string {
  return path.relative(rootDir, targetPath).split(path.sep).join("/");
}

function collectFilesRecursive(
  absPath: string,
  out: Set<string>,
  skipIgnored: boolean,
): void {
  const stat = fs.lstatSync(absPath);
  if (stat.isSymbolicLink()) {
    return;
  }
  if (stat.isFile()) {
    out.add(absPath);
    return;
  }
  if (!stat.isDirectory()) {
    return;
  }
  const entries = fs.readdirSync(absPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    if (skipIgnored && IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    collectFilesRecursive(path.join(absPath, entry.name), out, true);
  }
}

export function computeSourceFingerprint(
  rootDir: string,
  paths: readonly string[],
): string {
  const hash = crypto.createHash("sha256");
  if (paths.length === 0) {
    hash.update("EMPTY\n", "utf8");
    return hash.digest("hex");
  }

  const normalizedInputs = [...new Set(paths.map((p) => p.trim()).filter(Boolean))].sort();
  const discoveredFiles = new Set<string>();
  const missingEntries: string[] = [];

  for (const entry of normalizedInputs) {
    const absPath = path.isAbsolute(entry)
      ? entry
      : path.resolve(rootDir, entry);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(absPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        missingEntries.push(
          path.isAbsolute(entry)
            ? entry.split(path.sep).join("/")
            : toPosixRelative(rootDir, absPath),
        );
        continue;
      }
      throw err;
    }
    if (stat.isSymbolicLink()) {
      continue;
    }
    const baseName = path.basename(absPath);
    collectFilesRecursive(absPath, discoveredFiles, !IGNORED_DIRS.has(baseName));
  }

  const records: string[] = [];
  for (const absFile of discoveredFiles) {
    const rel = toPosixRelative(rootDir, absFile);
    const sha = computeFileSha256(absFile);
    records.push(`FILE:${rel}\0${sha}\n`);
  }
  for (const missing of missingEntries) {
    records.push(`MISSING:${missing}\n`);
  }

  records.sort();
  if (records.length === 0) {
    hash.update("EMPTY\n", "utf8");
  } else {
    for (const record of records) {
      hash.update(record, "utf8");
    }
  }
  return hash.digest("hex");
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepMerge(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, patchVal] of Object.entries(patch)) {
    if (UNSAFE_MERGE_KEYS.has(key)) {
      continue;
    }
    const baseVal = result[key];
    if (isPlainObject(baseVal) && isPlainObject(patchVal)) {
      result[key] = deepMerge(baseVal, patchVal);
    } else {
      result[key] = patchVal;
    }
  }
  return result;
}
