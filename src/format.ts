import { stripVTControlCharacters } from "node:util";
import type { PaceState, QuotaReport } from "./types.js";

const paceLabels: Record<PaceState, string> = {
  idle: "IDLE",
  cool: "COOL",
  on_pace: "ON PACE",
  hot: "HOT",
  critical: "CRITICAL",
  exhausted: "EXHAUSTED",
};

function clean(value: string): string {
  return stripVTControlCharacters(value)
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function percent(value: number): string {
  return Number.isFinite(value) ? `${Number(value.toFixed(1))}%` : "—";
}

function duration(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 0) return "now";
  if (ms < 60_000) return "<1m";
  const minutes = Math.ceil(ms / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const rest = minutes % 60;
  return [days && `${days}d`, hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(" ");
}

export function formatTerminalReport(report: QuotaReport): string {
  const lines = [`ai-quota  ·  ${paceLabels[report.overallPace]}`];
  if (!report.providers.length) lines.push("", "No providers found.");

  for (const provider of report.providers) {
    const plan = provider.plan ? clean(provider.plan) : "";
    lines.push("", `${clean(provider.displayName)}${plan ? ` (${plan})` : ""}  [${paceLabels[provider.worstPace]}]`);
    if (!provider.windows.length) lines.push("  No quota windows.");

    for (const window of provider.windows) {
      const used = Number.isFinite(window.usedPercent) ? window.usedPercent : 0;
      const filled = Math.round(Math.max(0, Math.min(100, used)) / 5);
      const bar = "█".repeat(filled) + "░".repeat(20 - filled);
      lines.push(`  ${clean(window.label)}  [${paceLabels[window.pace]}]`);
      lines.push(`  ${bar}  ${percent(window.usedPercent)} used / ${percent(window.elapsedPercent)} elapsed`);
      const details = [`Reset ${duration(window.remainingMs)}`];
      if ((window.pace === "hot" || window.pace === "critical") && window.etaExhaustionMs != null) {
        details.push(`Exhaustion ETA ${duration(window.etaExhaustionMs)}`);
      }
      details.push(`Safe budget ${percent(window.safeHourlyBudgetPercent)}/h`);
      lines.push(`  ${details.join("  ·  ")}`);
    }

    const notes = provider.notes ? clean(provider.notes) : "";
    if (notes) lines.push(`  ${notes}`);
  }

  if (report.warnings.length) {
    lines.push("", ...report.warnings.map((warning) => `Warning: ${clean(warning)}`));
  }
  return `${lines.join("\n")}\n`;
}

export function formatStatusline(report: QuotaReport): string {
  const parts = report.providers.map((provider) => {
    // Surface the most-used window among those driving the provider's pace badge.
    const windows = provider.windows.filter((window) => window.pace === provider.worstPace);
    const used = Math.max(...(windows.length ? windows : provider.windows).map((window) => window.usedPercent));
    return `${clean(provider.displayName)} ${percent(used)} (${clean(provider.worstPace)})`;
  });
  if (!parts.length) parts.push(`ai-quota: no providers (${clean(report.overallPace)})`);
  if (report.warnings.length) {
    parts.push(`${report.warnings.length} warning${report.warnings.length === 1 ? "" : "s"}`);
  }
  return parts.join(" | ");
}
