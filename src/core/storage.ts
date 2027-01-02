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
    bestRepairPath: path.join(rsiDir, "best_repair.json"),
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

function isInsideRoot(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(rootDir, targetPath);
  return (
    rel.length > 0 &&
    rel !== "." &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function isEqualOrInsideRoot(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(rootDir, targetPath);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

export function resolveTrackedFilePath(
  rootDir: string,
  rawPath: string,
): { rel: string; abs: string } {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    throw new Error("Tracked file path must be non-empty.");
  }
  if (path.isAbsolute(trimmed)) {
    throw new Error(
      `Tracked file path must be relative to workspace root: "${trimmed}".`,
    );
  }
  const resolvedRoot = path.resolve(rootDir);
  const abs = path.resolve(resolvedRoot, trimmed);
  if (!isInsideRoot(resolvedRoot, abs)) {
    throw new Error(
      `Tracked file path escapes workspace root: "${trimmed}".`,
    );
  }

  if (fs.existsSync(resolvedRoot)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    let checkPath = abs;
    while (!fs.existsSync(checkPath)) {
      const parent = path.dirname(checkPath);
      if (parent === checkPath) {
        break;
      }
      checkPath = parent;
    }
    if (fs.existsSync(checkPath)) {
      const realCheck = fs.realpathSync(checkPath);
      const valid =
        checkPath === abs
          ? isInsideRoot(realRoot, realCheck)
          : isEqualOrInsideRoot(realRoot, realCheck);
      if (!valid) {
        throw new Error(
          `Tracked file path resolves outside workspace root via symlink: "${trimmed}".`,
        );
      }
    }
  }

  const rel = path.relative(resolvedRoot, abs).split(path.sep).join("/");
  return { rel, abs };
}

export function normalizeTrackedFiles(
  rootDir: string,
  rawPaths: readonly string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawPaths) {
    if (raw.trim().length === 0) {
      continue;
    }
    const { rel } = resolveTrackedFilePath(rootDir, raw);
    if (!seen.has(rel)) {
      seen.add(rel);
      out.push(rel);
    }
  }
  return out;
}

export function getSnapshotPath(
  paths: WorkspacePaths,
  slot: string,
  relPath: string,
): string {
  return path.join(paths.rsiDir, "snapshots", slot, ...relPath.split("/"));
}

export function copyFileAtomic(srcPath: string, destPath: string): void {
  const dir = path.dirname(destPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(destPath)}.tmp-${process.pid}-${crypto.randomUUID()}`,
  );
  try {
    fs.copyFileSync(srcPath, tmpPath);
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup failure when surfacing the original copy error.
    }
    throw err;
  }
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
