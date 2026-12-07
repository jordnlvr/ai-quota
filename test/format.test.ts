import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDashboardHtml } from "../dist/dashboard.js";
import { formatStatusline, formatTerminalReport } from "../dist/format.js";
import type { PaceState, QuotaReport, WindowPace } from "../dist/types.js";

const generatedAt = "2026-01-01T10:00:00.000Z";

function fixture(pace: PaceState, usedPercent = 42): QuotaReport {
  return {
    schemaVersion: 1,
    tool: "ai-quota",
    version: "0.1.0",
    generatedAt,
    overallPace: pace,
    warnings: [],
    providers: [{
      provider: "claude",
      displayName: "Claude",
      plan: "Max",
      source: "demo",
      collectedAt: generatedAt,
      worstPace: pace,
      totalTokens: 34_592,
      windows: [{
        id: "short",
        label: "5-hour window",
        windowHours: 5,
        usedPercent,
        resetsAt: "2026-01-01T13:00:00.000Z",
        elapsedPercent: 40,
        remainingPercent: 100 - usedPercent,
        remainingMs: 3 * 3_600_000,
        burnRatio: usedPercent / 40,
        pace,
        projectedEndPercent: usedPercent / 0.4,
        etaExhaustionMs: 90 * 60_000,
        safeHourlyBudgetPercent: 19.3,
      }],
    }],
  };
}

const cases = [
  ["idle", 0, "IDLE", "Idle"],
  ["cool", 18, "COOL", "Cool"],
  ["on_pace", 42, "ON PACE", "On pace"],
  ["hot", 78, "HOT", "Hot"],
  ["critical", 94, "CRITICAL", "Critical"],
  ["exhausted", 100, "EXHAUSTED", "Exhausted"],
] as const;

for (const [pace, used, badge, dashboardLabel] of cases) {
  test(`all renderers present the ${pace} state`, () => {
    const report = fixture(pace, used);
    const terminal = formatTerminalReport(report);
    const filled = Math.round(used / 5);
    assert.ok(terminal.startsWith(`ai-quota  ·  ${badge}`));
    assert.ok(terminal.includes(`5-hour window  [${badge}]`));
    assert.ok(terminal.includes("█".repeat(filled) + "░".repeat(20 - filled)));
    assert.ok(terminal.includes(`${used}% used / 40% elapsed`));
    assert.match(terminal, /Reset 3h/);
    assert.match(terminal, /Safe budget 19\.3%\/h/);
    assert.equal(terminal.includes("Exhaustion ETA 1h 30m"), pace === "hot" || pace === "critical");
    assert.equal(formatStatusline(report), `Claude ${used}% (${pace})`);

    const html = renderDashboardHtml(report);
    assert.ok(html.includes(`<span class="pill ${pace}">${dashboardLabel}</span>`));
    assert.ok(html.includes(`style="width:${used}%"`));
    assert.ok(html.includes('style="--elapsed:40%"'));
    assert.match(html, /Resets in<\/dt><dd>3h/);
    assert.match(html, /Exhaustion ETA<\/dt><dd>1h 30m/);
    assert.match(html, /Safe budget<\/dt><dd>19\.3%\/h/);
  });
}

test("statusline picks the highest usage among the windows driving each provider's pace", () => {
  const report = fixture("hot", 78);
  const claude = fixture("on_pace", 42).providers[0];
  const codex = report.providers[0];
  codex.displayName = "Codex";
  codex.windows.unshift(
    { ...codex.windows[0], pace: "cool", usedPercent: 87 },
    { ...codex.windows[0], usedPercent: 50 },
  );
  const gemini = fixture("cool", 18).providers[0];
  gemini.displayName = "Gemini";
  report.providers = [claude, codex, gemini];
  assert.equal(formatStatusline(report), "Claude 42% (on_pace) | Codex 78% (hot) | Gemini 18% (cool)");
});

test("empty reports display a readable state and preserve warnings", () => {
  const report = fixture("idle");
  report.providers = [];
  report.warnings = ["Claude local logs unavailable", "No snapshot loaded"];
  assert.match(formatTerminalReport(report), /No providers found/);
  assert.match(formatTerminalReport(report), /Warning: Claude local logs unavailable/);
  assert.equal(formatStatusline(report), "ai-quota: no providers (idle) | 2 warnings");
  const html = renderDashboardHtml(report);
  assert.match(html, /No providers found/);
  assert.match(html, /<dt>Providers<\/dt><dd>0<\/dd>/);
  assert.match(html, /<dt>Active Windows<\/dt><dd>0<\/dd>/);
  assert.match(html, /<dt>Total Tokens<\/dt><dd>—<\/dd>/);
  assert.match(html, /Claude local logs unavailable/);
  assert.match(html, /No snapshot loaded/);
});

test("a provider with no quota windows reports unknown usage", () => {
  const report = fixture("idle");
  report.providers[0].windows = [];
  assert.match(formatTerminalReport(report), /No quota windows/);
  assert.equal(formatStatusline(report), "Claude — (idle)");
  assert.match(renderDashboardHtml(report), /No quota windows/);
});

test("terminal output strips escape sequences, newlines and control characters from text", () => {
  const report = fixture("hot", 78);
  const provider = report.providers[0];
  provider.displayName = "\u001b[31mCodex\u001b[0m\r\nPro";
  provider.plan = "Plus\tplan";
  provider.notes = "From\u0000local\u2028logs";
  provider.windows[0].label = "5-hour\u202e window";
  report.warnings = ["Log\nmissing\u0007"];
  const terminal = formatTerminalReport(report);
  assert.match(terminal, /Codex Pro \(Plus plan\)/);
  assert.match(terminal, /5-hour window/);
  assert.match(terminal, /From local logs/);
  assert.match(terminal, /Warning: Log missing/);
  assert.doesNotMatch(terminal.replaceAll("\n", ""), /[\p{Cc}\p{Cf}\u2028\u2029]/u);
  assert.equal(formatStatusline(report), "Codex Pro 78% (hot) | 1 warning");
});

test("dashboard escapes text and attributes and admits only known pace classes", () => {
  const report = fixture("hot", 78);
  const script = "<script>alert(1)</script>";
  const payload = `"'${script}&`;
  const provider = report.providers[0];
  report.generatedAt = payload;
  report.overallPace = payload as PaceState;
  report.warnings = [script];
  provider.displayName = script;
  provider.plan = payload;
  provider.notes = payload;
  provider.worstPace = payload as PaceState;
  provider.windows[0].label = script;
  provider.windows[0].pace = payload as PaceState;
  const html = renderDashboardHtml(report, { liveApiUrl: `/api/quota?q=${payload}` });
  const escaped = "&quot;&#39;&lt;script&gt;alert(1)&lt;/script&gt;&amp;";
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.ok(html.includes(`<h3>&lt;script&gt;alert(1)&lt;/script&gt;</h3>`));
  assert.ok(html.includes(`<h4>&lt;script&gt;alert(1)&lt;/script&gt;</h4>`));
  assert.ok(html.includes(`<li>&lt;script&gt;alert(1)&lt;/script&gt;</li>`));
  assert.ok(html.includes(`<p>${escaped} · Demo</p>`));
  assert.ok(html.includes(`class="provider-notes">${escaped}</p>`));
  assert.ok(html.includes(`datetime="${escaped}"`));
  assert.ok(html.includes(`data-api-url="/api/quota?q=${escaped}"`));
  assert.match(html, /class="window idle"/);
});

test("dashboard is standalone, uses the exact CSP and has an inline SVG favicon", () => {
  const report = fixture("hot", 78);
  const html = renderDashboardHtml(report);
  assert.ok(html.includes("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'"));
  const resourceAttributes = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(resourceAttributes.length, 1);
  assert.match(resourceAttributes[0], /^data:image\/svg\+xml,%3Csvg/);
  assert.match(html, /rel="icon" type="image\/svg\+xml"/);
  assert.doesNotMatch(html, /@import|\/favicon\.ico|\bid="refresh"/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /id="theme-toggle"/);
  assert.match(renderDashboardHtml(report, { liveApiUrl: "/api/quota" }), /id="refresh" data-api-url="\/api\/quota"/);
});

test("dashboard clamps bar markers and avoids inventing totals from overlapping windows", () => {
  const report = fixture("exhausted", 120);
  const provider = report.providers[0];
  delete provider.totalTokens;
  Object.assign(provider.windows[0], {
    elapsedPercent: -4,
    tokensUsed: 2000,
    etaExhaustionMs: null,
  } satisfies Partial<WindowPace>);
  const html = renderDashboardHtml(report);
  assert.match(html, /style="width:100%"/);
  assert.match(html, /style="--elapsed:0%"/);
  assert.match(html, /Exhaustion ETA<\/dt><dd>—<\/dd>/);
  assert.match(html, /Total Tokens<\/dt><dd>—<\/dd>/);
  assert.match(formatTerminalReport(report), /█{20}  120% used/);
});
