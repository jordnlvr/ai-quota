export type ProviderId = "claude" | "codex" | "gemini" | "custom";

export type PaceState = "idle" | "cool" | "on_pace" | "hot" | "critical" | "exhausted";

export interface QuotaWindowInput {
  id: string;
  label: string;
  windowHours: number;
  usedPercent: number;
  resetsAt: string;
  tokensUsed?: number;
  estimatedCostUsd?: number;
}

export interface ProviderSnapshotInput {
  provider: ProviderId;
  displayName: string;
  plan?: string;
  source: "local-logs" | "snapshot-file" | "demo";
  collectedAt: string;
  windows: QuotaWindowInput[];
  sessionCount?: number;
  totalTokens?: number;
  notes?: string;
}

export interface WindowPace extends QuotaWindowInput {
  elapsedPercent: number;
  remainingPercent: number;
  remainingMs: number;
  burnRatio: number;
  pace: PaceState;
  projectedEndPercent: number;
  etaExhaustionMs: number | null;
  safeHourlyBudgetPercent: number;
}

export interface ProviderPaceReport {
  provider: ProviderId;
  displayName: string;
  plan?: string;
  source: ProviderSnapshotInput["source"];
  collectedAt: string;
  worstPace: PaceState;
  windows: WindowPace[];
  sessionCount?: number;
  totalTokens?: number;
  notes?: string;
}

export interface QuotaReport {
  schemaVersion: 1;
  tool: "ai-quota";
  version: string;
  generatedAt: string;
  overallPace: PaceState;
  providers: ProviderPaceReport[];
  warnings: string[];
}
