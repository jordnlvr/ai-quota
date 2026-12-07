#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildDemoSnapshots, collectLocalLogs, loadSnapshotFile } from "./collectors.js";
import { formatStatusline, formatTerminalReport } from "./format.js";
import { evaluateReport } from "./pacing.js";
import { startDashboardServer } from "./server.js";

const HELP = `Usage:
  ai-quota [status] [--demo | --input <file>] [--json | --statusline]
  ai-quota serve [--demo | --input <file>] [--port <n>]

Options:
  --demo          Use sample quota data
  --input <file>  Read quota snapshots from a JSON file
  --json          Print the report as JSON
  --statusline    Print a single-line status
  --port <n>      Set the dashboard port (default: 4318)
  --help          Show this help
  --version       Show the installed version`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      demo: { type: "boolean" },
      input: { type: "string" },
      json: { type: "boolean" },
      statusline: { type: "boolean" },
      port: { type: "string" },
      help: { type: "boolean" },
      version: { type: "boolean" },
    },
  });
  const [command = "status"] = positionals;
  if (positionals.length > 1 || (command !== "status" && command !== "serve")) {
    throw new Error("Expected the status or serve command.");
  }
  if (values.help) {
    console.log(HELP);
    return;
  }

  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  if (values.version) {
    console.log(version);
    return;
  }

  const { demo, input, json, statusline } = values;
  if (demo && input !== undefined) throw new Error("Choose either --demo or --input.");
  if (json && statusline) throw new Error("Choose either --json or --statusline.");
  if (command === "serve" && (json || statusline)) {
    throw new Error("--json and --statusline are status options.");
  }
  if (command === "status" && values.port !== undefined) {
    throw new Error("--port is a serve option.");
  }

  const getReport = async () => {
    const nowMs = Date.now();
    if (demo) return evaluateReport(buildDemoSnapshots(nowMs), version, nowMs);
    if (input !== undefined) return evaluateReport(await loadSnapshotFile(input), version, nowMs);
    const { snapshots, warnings } = await collectLocalLogs({ nowMs });
    return evaluateReport(snapshots, version, nowMs, warnings);
  };

  if (command === "serve") {
    const portText = values.port ?? "4318";
    const port = Number(portText);
    if (!/^\d+$/.test(portText) || port > 65_535) {
      throw new Error("--port must be an integer from 0 to 65535.");
    }
    if (input !== undefined) await loadSnapshotFile(input);
    const server = await startDashboardServer({ port, getReport });
    console.log(`ai-quota dashboard at ${server.url}`);
    return;
  }

  const report = await getReport();
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    process.stdout.write(statusline ? formatStatusline(report) : formatTerminalReport(report));
  }
}

main().catch((error: unknown) => {
  console.error(`ai-quota: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
});
