import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, truncate, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  buildDemoSnapshots,
  collectLocalLogs,
  evaluateReport,
  loadSnapshotFile,
  startDashboardServer,
} from "../dist/index.js";

const HOUR_MS = 3600_000;
const NOW = Date.parse("2026-01-02T12:00:00Z");
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = promisify(execFile);

async function tempHome(context: TestContext): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "ai-quota-test-"));
  context.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

function hoursAgo(hours: number): string {
  return new Date(NOW - hours * HOUR_MS).toISOString();
}

async function writeLog(path: string, records: unknown[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, records.map((record) => JSON.stringify(record)).join("\n"));
}

test("builds a three-provider demo with the requested plans, durations and pace mix", () => {
  const snapshots = buildDemoSnapshots(NOW);
  assert.deepEqual(snapshots.map(({ provider, plan, windows }) => [
    provider, plan, windows.map((window) => window.windowHours),
  ]), [
    ["claude", "Max", [5, 168]],
    ["codex", "Pro", [5, 168]],
    ["gemini", "AI Ultra", [5, 24]],
  ]);
  assert.ok(snapshots.every((snapshot) => snapshot.source === "demo" && snapshot.collectedAt === hoursAgo(0)));
  const report = evaluateReport(snapshots, "test", NOW);
  const paces = report.providers.flatMap((provider) => provider.windows.map((window) => window.pace));
  assert.deepEqual(new Set(paces), new Set(["cool", "on_pace", "hot"]));
});

test("loads a provider array and a providers wrapper from a snapshot file", async (context) => {
  const file = join(await tempHome(context), "quota.json");
  const snapshots = buildDemoSnapshots(NOW);
  for (const data of [snapshots, { providers: snapshots }]) {
    await writeFile(file, JSON.stringify(data));
    assert.deepEqual(await loadSnapshotFile(file), snapshots);
  }
});

test("rejects malformed JSON and invalid snapshot fields", async (context) => {
  const file = join(await tempHome(context), "quota.json");
  await writeFile(file, "{broken");
  await assert.rejects(loadSnapshotFile(file), /Invalid snapshot JSON/);
  const [provider] = buildDemoSnapshots(NOW);
  const [window] = provider.windows;
  const malformed = [
    { providers: false },
    [{ ...provider, provider: "unknown" }],
    [{ ...provider, source: undefined }],
    [{ ...provider, collectedAt: "yesterday" }],
    [{ ...provider, totalTokens: -1 }],
    [{ ...provider, windows: [{ ...window, usedPercent: "5" }] }],
    [{ ...provider, windows: [{ ...window, resetsAt: "bad date" }] }],
    [{ ...provider, windows: [{ ...window, windowHours: 0 }] }],
  ];
  for (const value of malformed) {
    await writeFile(file, JSON.stringify(value));
    await assert.rejects(loadSnapshotFile(file), /Invalid snapshot/);
  }
});

test("collects rolling Claude, Codex and Gemini token activity from session files", async (context) => {
  const homeDir = await tempHome(context);
  const claude = join(homeDir, ".claude", "projects", "fixture", "session.jsonl");
  await writeLog(claude, [
    { timestamp: hoursAgo(1), message: { usage: { input_tokens: 40, output_tokens: 60 } } },
    { timestamp: hoursAgo(24), usage: { total_tokens: 200 } },
    { timestamp: hoursAgo(169), usage: { total_tokens: 400 } },
    { timestamp: hoursAgo(-1), total_tokens: 800 },
  ]);
  await writeFile(claude, "\n{partial", { flag: "a" });
  await writeLog(join(homeDir, ".codex", "sessions", "2026", "01", "session.jsonl"), [
    { timestamp: hoursAgo(10), payload: { info: { total_token_usage: { total_tokens: 100 } } } },
    { timestamp: hoursAgo(4), payload: { info: {
      last_token_usage: { input_tokens: 20, output_tokens: 30, total_tokens: 50 },
      total_token_usage: { total_tokens: 150 },
    } } },
    { timestamp: hoursAgo(1), payload: { info: { total_token_usage: { total_tokens: 240 } } } },
  ]);
  const gemini = join(homeDir, ".gemini", "tmp", "fixture", "chats", "session.json");
  await mkdir(dirname(gemini), { recursive: true });
  await writeFile(gemini, JSON.stringify({ messages: [
    { timestamp: hoursAgo(5), tokens: { input: 11, output: 13, total: 24 } },
  ] }));

  const { snapshots, warnings } = await collectLocalLogs({ homeDir, nowMs: NOW });
  assert.deepEqual(snapshots.map(({ provider, sessionCount, totalTokens, windows }) => [
    provider, sessionCount, totalTokens, windows.map((window) => window.tokensUsed),
  ]), [
    ["claude", 1, 300, [100, 300]],
    ["codex", 1, 240, [140, 240]],
    ["gemini", 1, 24, [24, 24]],
  ]);
  assert.ok(snapshots.every((snapshot) => snapshot.source === "local-logs"
    && snapshot.windows.every((window) => window.usedPercent === 0)));
  assert.match(warnings.join(" "), /do not include subscription quota/);
});

test("skips oversized files and takes the newest 200 eligible logs", async (context) => {
  const homeDir = await tempHome(context);
  const logs = join(homeDir, ".claude", "projects", "fixture");
  await mkdir(logs, { recursive: true });
  for (let index = 0; index <= 200; index++) {
    const file = join(logs, `session-${index}.jsonl`);
    await writeFile(file, JSON.stringify({ timestamp: hoursAgo(1), total_tokens: index === 0 ? 99 : 1 }));
    const modified = new Date(NOW - HOUR_MS + index * 1000);
    await utimes(file, modified, modified);
  }
  const oversized = join(logs, "oversized.jsonl");
  await writeFile(oversized, `${JSON.stringify({ timestamp: hoursAgo(1), total_tokens: 400 })}\n`);
  await truncate(oversized, 2 * 1024 * 1024 + 1);

  const { snapshots } = await collectLocalLogs({ homeDir, nowMs: NOW });
  assert.equal(snapshots[0].sessionCount, 200);
  assert.equal(snapshots[0].totalTokens, 200);
});

test("returns a helpful warning when local log directories are absent", async (context) => {
  const homeDir = await tempHome(context);
  assert.deepEqual(await collectLocalLogs({ homeDir, nowMs: NOW }), {
    snapshots: [],
    warnings: ["No local CLI session logs found. Pass --demo or --input <file>."],
  });
});

test("serves live dashboard HTML and fresh uncached JSON on localhost", async (context) => {
  const snapshots = buildDemoSnapshots(NOW);
  let requestCount = 0;
  const server = await startDashboardServer({
    port: 0,
    getReport: async () => evaluateReport(snapshots, "test", NOW, [`Request ${++requestCount}`]),
  });
  context.after(server.close);
  assert.equal(new URL(server.url).hostname, "127.0.0.1");

  const page = await fetch(server.url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
  assert.match(await page.text(), /<!doctype html>/i);

  const api = await fetch(`${server.url}/api/quota`);
  assert.equal(api.status, 200);
  assert.equal(api.headers.get("content-type"), "application/json");
  assert.equal(api.headers.get("cache-control"), "no-store");
  assert.deepEqual(await api.json(), evaluateReport(snapshots, "test", NOW, ["Request 2"]));

  const missing = await fetch(`${server.url}/missing`);
  assert.equal(missing.status, 404);
  await missing.text();
  assert.equal(requestCount, 2);
});

test("CLI prints a demo JSON report and a one-line demo status", async () => {
  const json = await run(process.execPath, [cli, "--demo", "--json"]);
  assert.equal(json.stderr, "");
  const report = JSON.parse(json.stdout);
  assert.equal(report.tool, "ai-quota");
  assert.equal(report.overallPace, "hot");
  assert.equal(report.providers.length, 3);

  const statusline = await run(process.execPath, [cli, "status", "--demo", "--statusline"]);
  assert.equal(statusline.stderr, "");
  assert.match(statusline.stdout.trim(), /^\S[^\r\n]*$/);
});

test("CLI rejects an unknown flag and missing or malformed input with exit code 2", async (context) => {
  const file = join(await tempHome(context), "nonsnapshot.json");
  await assert.rejects(run(process.execPath, [cli, "--unknown"]), { code: 2 });
  await assert.rejects(run(process.execPath, [cli, "--input", file]), { code: 2 });
  await writeFile(file, "{}");
  await assert.rejects(run(process.execPath, [cli, "serve", "--port", "0", "--input", file]), { code: 2 });
});
