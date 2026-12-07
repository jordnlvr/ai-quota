import type { QuotaReport } from "./types.js";

export interface DashboardOptions {
  liveApiUrl?: string;
}

export function renderDashboardHtml(report: QuotaReport, _options?: DashboardOptions): string {
  return `<!doctype html><html><body><h1>ai-quota (${report.overallPace})</h1></body></html>`;
}
