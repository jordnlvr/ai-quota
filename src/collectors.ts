import { constants } from "node:fs";
import { lstat, open, opendir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import type { ProviderSnapshotInput, QuotaWindowInput } from "./types.js";

const HOUR_MS = 3600_000;
const MAX_FILES = 200;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const NO_LOGS = "No local CLI session logs found. Pass --demo or --input <file>.";
const NO_ACTIVITY = "No recent token activity found in local CLI session logs. Pass --demo or --input <file>.";
const LOCAL_ACTIVITY_NOTE = "Local token activity only. Session logs do not include subscription quota percentages or reset times.";
const LOG_PROVIDERS = [
  { provider: "claude", displayName: "Claude", directory: [".claude", "projects"] },
  { provider: "codex", displayName: "Codex", directory: [".codex", "sessions"] },
  { provider: "gemini", displayName: "Gemini", directory: [".gemini", "tmp"] },
] as const;

export function buildDemoSnapshots(nowMs = Date.now()): ProviderSnapshotInput[] {
  const collectedAt = new Date(nowMs).toISOString();
  const providers = [
    { provider: "claude", displayName: "Claude", plan: "Max", windows: [[5, 2, 48], [168, 96, 38]] },
    { provider: "codex", displayName: "Codex", plan: "Pro", windows: [[5, 3, 54], [168, 72, 52]] },
    { provider: "gemini", displayName: "Gemini", plan: "AI Ultra", windows: [[5, 2, 18], [24, 14, 54]] },
  ] as const;

  return providers.map(({ windows, ...provider }) => ({
    ...provider,
    source: "demo",
    collectedAt,
    windows: windows.map(([windowHours, elapsedHours, usedPercent]) => {
      const label = windowHours === 168 ? "7d" : `${windowHours}h`;
      return {
        id: label,
        label,
        windowHours,
        usedPercent,
        resetsAt: new Date(nowMs + (windowHours - elapsedHours) * HOUR_MS).toISOString(),
      };
    }),
  }));
}

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : undefined;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isDate(value: unknown): boolean {
  return isText(value) && Number.isFinite(Date.parse(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isOptional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

function isWindow(value: unknown): value is QuotaWindowInput {
  const window = object(value);
  return window !== undefined
    && isText(window.id)
    && isText(window.label)
    && isFiniteNumber(window.windowHours)
    && window.windowHours > 0
    && Number.isFinite(window.windowHours * HOUR_MS)
    && isFiniteNumber(window.usedPercent)
    && isDate(window.resetsAt)
    && isOptional(window.tokensUsed, isCount)
    && isOptional(window.estimatedCostUsd, (cost) => isFiniteNumber(cost) && cost >= 0);
}

function isProvider(value: unknown): value is ProviderSnapshotInput {
  const provider = object(value);
  return provider !== undefined
    && ["claude", "codex", "gemini", "custom"].includes(provider.provider as string)
    && ["local-logs", "snapshot-file", "demo"].includes(provider.source as string)
    && isText(provider.displayName)
    && isOptional(provider.plan, isText)
    && isDate(provider.collectedAt)
    && Array.isArray(provider.windows)
    && provider.windows.every(isWindow)
    && isOptional(provider.sessionCount, isCount)
    && isOptional(provider.totalTokens, isCount)
    && isOptional(provider.notes, (notes) => typeof notes === "string");
}

export async function loadSnapshotFile(filePath: string): Promise<ProviderSnapshotInput[]> {
  const contents = await readFile(filePath, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new Error(`Invalid snapshot JSON in ${filePath}.`);
  }

  const providers: unknown = Array.isArray(value) ? value : object(value)?.providers;
  if (!Array.isArray(providers)) {
    throw new Error(`Invalid snapshot in ${filePath}. Expected an array of providers.`);
  }

  return providers.map((provider: unknown, index) => {
    if (!isProvider(provider)) {
      throw new Error(`Invalid snapshot in ${filePath}. Invalid provider at index ${index}.`);
    }
    return provider;
  });
}

type LogProvider = typeof LOG_PROVIDERS[number]["provider"];

interface LogFile {
  path: string;
  provider: LogProvider;
  mtimeMs: number;
}

function newestFirst(left: LogFile, right: LogFile): number {
  return right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path);
}

async function findLogs(directory: string, provider: LogProvider, files: LogFile[]): Promise<void> {
  const directoryInfo = await lstat(directory).catch(() => undefined);
  if (!directoryInfo?.isDirectory()) return;

  const entries = await opendir(directory).catch(() => undefined);
  if (!entries) return;

  for await (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await findLogs(path, provider, files);
      continue;
    }

    const extension = extname(entry.name);
    if (!entry.isFile() || (extension !== ".jsonl" && !(provider === "gemini" && extension === ".json"))) {
      continue;
    }

    const info = await lstat(path).catch(() => undefined);
    if (info?.isFile() && info.size <= MAX_FILE_BYTES) {
      files.push({ path, provider, mtimeMs: info.mtimeMs });
      if (files.length >= 2 * MAX_FILES) files.sort(newestFirst).splice(MAX_FILES);
    }
  }
}

async function readLog(path: string): Promise<string | undefined> {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_FILE_BYTES) return undefined;
      // The fixed buffer also bounds the read if a session grows after the stat.
      const buffer = Buffer.allocUnsafe(info.size + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      if (bytesRead > info.size) return undefined;
      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await file.close();
    }
  } catch {
    // Optional session files can disappear or be inaccessible while scanning.
    return undefined;
  }
}

function parseJson(contents: string): unknown {
  try {
    return JSON.parse(contents);
  } catch {
    return undefined;
  }
}

function tokenCount(value: unknown): number | undefined {
  const usage = object(value);
  if (!usage) return undefined;
  const total = usage.total_tokens ?? usage.total;
  if (isCount(total)) return total;
  const input = usage.input_tokens ?? usage.input;
  const output = usage.output_tokens ?? usage.output;
  if (isCount(input) || isCount(output)) {
    return (isCount(input) ? input : 0) + (isCount(output) ? output : 0);
  }
  return undefined;
}

interface TokenActivity {
  timestamp: number;
  tokens: number;
}

function* readJsonLines(contents: string): Iterable<unknown> {
  let start = 0;
  while (start < contents.length) {
    const end = contents.indexOf("\n", start);
    if (end === -1) {
      yield parseJson(contents.slice(start));
      return;
    }
    yield parseJson(contents.slice(start, end));
    start = end + 1;
  }
}

function* readActivity(file: LogFile, contents: string): Iterable<TokenActivity> {
  const geminiSession = file.provider === "gemini" && extname(file.path) === ".json";
  const sessionMessages = geminiSession ? object(parseJson(contents))?.messages : undefined;
  const messages = geminiSession
    ? Array.isArray(sessionMessages) ? sessionMessages as unknown[] : []
    : readJsonLines(contents);

  let previousCodexTotal = 0;
  for (const message of messages) {
    const record = object(message);
    if (!record) continue;

    const info = object(object(record.payload)?.info);
    const codexTotal = tokenCount(info?.total_token_usage);
    let tokens = tokenCount(info?.last_token_usage)
      ?? tokenCount(object(record.message)?.usage)
      ?? tokenCount(record.usage)
      ?? tokenCount(record.tokens)
      ?? tokenCount(record);
    if (file.provider === "codex" && codexTotal !== undefined) {
      tokens ??= codexTotal >= previousCodexTotal ? codexTotal - previousCodexTotal : codexTotal;
      previousCodexTotal = codexTotal;
    }

    const timestamp = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : file.mtimeMs;
    if (tokens !== undefined && tokens > 0 && Number.isFinite(timestamp)) {
      yield { timestamp, tokens };
    }
  }
}

export async function collectLocalLogs(
  options: { homeDir?: string; nowMs?: number } = {},
): Promise<{ snapshots: ProviderSnapshotInput[]; warnings: string[] }> {
  const { homeDir = homedir(), nowMs = Date.now() } = options;
  const collectedAt = new Date(nowMs).toISOString();
  const files: LogFile[] = [];
  for (const { provider, directory } of LOG_PROVIDERS) {
    await findLogs(join(homeDir, ...directory), provider, files);
  }

  const snapshots: ProviderSnapshotInput[] = [];
  const selected = files.sort(newestFirst).slice(0, MAX_FILES);
  for (const { provider, displayName } of LOG_PROVIDERS) {
    const windows = [
      { id: "5h", label: "5h", windowHours: 5, tokensUsed: 0 },
      { id: "7d", label: "7d", windowHours: 168, tokensUsed: 0 },
    ];
    let sessionCount = 0;
    for (const file of selected.filter((item) => item.provider === provider)) {
      const contents = await readLog(file.path);
      if (!contents) continue;

      let active = false;
      for (const { timestamp, tokens } of readActivity(file, contents)) {
        const age = nowMs - timestamp;
        if (age < 0 || age > 168 * HOUR_MS) continue;
        active = true;
        for (const window of windows) {
          if (age <= window.windowHours * HOUR_MS) window.tokensUsed += tokens;
        }
      }
      if (active) sessionCount++;
    }

    if (!sessionCount) continue;
    snapshots.push({
      provider,
      displayName,
      source: "local-logs",
      collectedAt,
      windows: windows.map((window) => ({
        ...window,
        usedPercent: 0,
        resetsAt: new Date(nowMs + window.windowHours * HOUR_MS).toISOString(),
      })),
      sessionCount,
      totalTokens: windows[1].tokensUsed,
      notes: LOCAL_ACTIVITY_NOTE,
    });
  }

  return {
    snapshots,
    warnings: snapshots.length ? [LOCAL_ACTIVITY_NOTE] : [selected.length ? NO_ACTIVITY : NO_LOGS],
  };
}
