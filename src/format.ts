import type { QuotaReport } from "./types.js";

export function formatTerminalReport(report: QuotaReport): string {
  return `ai-quota (${report.overallPace}) — ${report.providers.length} providers\n`;
}

export function formatStatusline(report: QuotaReport): string {
  return `ai-quota:${report.overallPace}\n`;
}
