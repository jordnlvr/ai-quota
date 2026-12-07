import type { PaceState, ProviderSnapshotInput, QuotaReport, QuotaWindowInput, WindowPace } from "./types.js";

export const PACE_ORDER = {
  idle: 0,
  cool: 1,
  on_pace: 2,
  hot: 3,
  critical: 4,
  exhausted: 5,
} as const satisfies Record<PaceState, number>;

export function worstPace(paces: PaceState[]): PaceState {
  return paces.reduce<PaceState>(
    (worst, pace) => PACE_ORDER[pace] > PACE_ORDER[worst] ? pace : worst,
    "idle",
  );
}

export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";

  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
  if (hours) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  return `${minutes}m`;
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function classifyPace(usedPercent: number, burnRatio: number, projectedEndPercent: number): PaceState {
  if (usedPercent >= 100) return "exhausted";
  if (usedPercent === 0) return "idle";
  if (usedPercent >= 90 || (burnRatio >= 1.5 && projectedEndPercent >= 120)) return "critical";
  if (burnRatio >= 1.15 && projectedEndPercent >= 100) return "hot";
  if (burnRatio >= 0.7) return "on_pace";
  return "cool";
}

export function evaluateWindowPace(input: QuotaWindowInput, nowMs: number): WindowPace {
  const usedPercent = clampPercent(input.usedPercent);
  const windowMs = input.windowHours * 3600_000;
  const remainingMs = Math.max(0, Date.parse(input.resetsAt) - nowMs);
  const elapsedMs = Math.max(0, windowMs - remainingMs);
  const elapsedPercent = clampPercent((elapsedMs / windowMs) * 100);
  const remainingPercent = 100 - usedPercent;
  const burnRatio = usedPercent === 0 ? 0 : usedPercent / (elapsedPercent < 1 ? 1 : elapsedPercent);
  const projectedEndPercent = elapsedPercent > 0
    ? Math.min(999, (usedPercent / elapsedPercent) * 100)
    : usedPercent;
  const etaExhaustionMs = usedPercent >= 100
    ? 0
    : usedPercent <= 0 || elapsedMs <= 0
      ? null
      : Math.round(remainingPercent / (usedPercent / elapsedMs));
  const safeHourlyBudgetPercent = remainingMs > 0
    ? Math.round((remainingPercent / (remainingMs / 3600_000)) * 10) / 10
    : 0;

  return {
    ...input,
    usedPercent,
    elapsedPercent,
    remainingPercent,
    remainingMs,
    burnRatio,
    pace: classifyPace(usedPercent, burnRatio, projectedEndPercent),
    projectedEndPercent,
    etaExhaustionMs,
    safeHourlyBudgetPercent,
  };
}

export function evaluateReport(
  snapshots: ProviderSnapshotInput[],
  version: string,
  nowMs = Date.now(),
  warnings: string[] = [],
): QuotaReport {
  const providers = snapshots.map((snapshot) => {
    const windows = snapshot.windows.map((window) => evaluateWindowPace(window, nowMs));
    return { ...snapshot, windows, worstPace: worstPace(windows.map((window) => window.pace)) };
  });

  return {
    schemaVersion: 1,
    tool: "ai-quota",
    version,
    generatedAt: new Date(nowMs).toISOString(),
    overallPace: worstPace(providers.map((provider) => provider.worstPace)),
    providers,
    warnings: [...warnings],
  };
}
