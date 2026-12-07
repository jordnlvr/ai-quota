import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateReport, evaluateWindowPace, formatDuration, PACE_ORDER, worstPace } from "../dist/index.js";
import type { PaceState, QuotaWindowInput } from "../dist/index.js";

const HOUR_MS = 3600_000;
const NOW = Date.parse("2026-01-02T12:00:00Z");
const baseWindow: QuotaWindowInput = {
  id: "5h",
  label: "5-hour window",
  windowHours: 5,
  usedPercent: 0,
  resetsAt: new Date(NOW + 2.5 * HOUR_MS).toISOString(),
};

const paceCases: [PaceState, number][] = [
  ["idle", -10],
  ["cool", 34],
  ["on_pace", 35],
  ["hot", 57.5],
  ["critical", 75],
  ["exhausted", 120],
];

for (const [pace, usedPercent] of paceCases) {
  test(`classifies a half-elapsed window as ${pace}`, () => {
    const result = evaluateWindowPace({ ...baseWindow, usedPercent }, NOW);
    assert.equal(result.pace, pace);
    assert.equal(result.usedPercent, Math.min(100, Math.max(0, usedPercent)));
  });
}

test("calculates time remaining, exhaustion ETA, projection and safe hourly budget", () => {
  const result = evaluateWindowPace({ ...baseWindow, usedPercent: 60 }, NOW);
  assert.equal(result.remainingMs, 2.5 * HOUR_MS);
  assert.equal(result.elapsedPercent, 50);
  assert.equal(result.remainingPercent, 40);
  assert.equal(result.burnRatio, 1.2);
  assert.equal(result.projectedEndPercent, 120);
  assert.equal(result.safeHourlyBudgetPercent, 16);
  assert.equal(result.etaExhaustionMs, 6_000_000);
  assert.equal(evaluateWindowPace({ ...baseWindow, usedPercent: 100 }, NOW).etaExhaustionMs, 0);
  assert.equal(evaluateWindowPace(baseWindow, NOW).etaExhaustionMs, null);
  assert.equal(evaluateWindowPace({ ...baseWindow, usedPercent: 60.1 }, NOW).safeHourlyBudgetPercent, 16);
});

test("handles a window before it starts, just after it starts, and after reset", () => {
  const input = { ...baseWindow, usedPercent: 90 };
  const resetsAt = Date.parse(input.resetsAt);
  const upcoming = evaluateWindowPace(input, resetsAt - 6 * HOUR_MS);
  assert.equal(upcoming.elapsedPercent, 0);
  assert.equal(upcoming.projectedEndPercent, 90);
  assert.equal(upcoming.etaExhaustionMs, null);

  const started = evaluateWindowPace(input, resetsAt - 4.99 * HOUR_MS);
  assert.equal(started.burnRatio, 90);
  assert.equal(started.projectedEndPercent, 999);

  const ended = evaluateWindowPace(input, resetsAt + 1);
  assert.equal(ended.elapsedPercent, 100);
  assert.equal(ended.remainingMs, 0);
  assert.equal(ended.safeHourlyBudgetPercent, 0);
  assert.equal(ended.pace, "critical");
});

test("ranks pace states from idle to exhausted", () => {
  const ordered = paceCases.map(([pace]) => pace);
  assert.deepEqual(Object.keys(PACE_ORDER), ordered);
  assert.equal(worstPace([]), "idle");
  for (const [index, pace] of ordered.entries()) {
    assert.equal(worstPace(ordered.slice(0, index + 1).reverse()), pace);
  }
});

test("formats durations at minute, hour and day boundaries", () => {
  assert.equal(formatDuration(59_999), "<1m");
  assert.equal(formatDuration(38 * 60_000), "38m");
  assert.equal(formatDuration(4 * HOUR_MS + 12 * 60_000), "4h 12m");
  assert.equal(formatDuration(53 * HOUR_MS + 59 * 60_000), "2d 5h");
  assert.equal(formatDuration(24 * HOUR_MS), "1d");
});

test("rolls up windows and providers and carries report metadata", () => {
  const generatedAt = new Date(NOW).toISOString();
  const warnings = ["fixture warning"];
  const report = evaluateReport([
    { provider: "custom", displayName: "Example", source: "snapshot-file", collectedAt: generatedAt, windows: [] },
    { provider: "claude", displayName: "Claude", source: "demo", collectedAt: generatedAt, windows: [
      { ...baseWindow, usedPercent: 75 },
      { ...baseWindow, usedPercent: 10 },
    ] },
  ], "1.2.3", NOW, warnings);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.tool, "ai-quota");
  assert.equal(report.version, "1.2.3");
  assert.equal(report.generatedAt, generatedAt);
  assert.equal(report.overallPace, "critical");
  assert.deepEqual(report.providers.map((provider) => provider.worstPace), ["idle", "critical"]);
  assert.deepEqual(report.warnings, warnings);
  assert.equal(evaluateReport([], "1.2.3", NOW).overallPace, "idle");
});
