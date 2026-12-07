import type { QuotaReport } from "./types.js";

export interface DashboardOptions {
  liveApiUrl?: string;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const paceLabels = {
  idle: "Idle", cool: "Cool", on_pace: "On pace",
  hot: "Hot", critical: "Critical", exhausted: "Exhausted",
};

function paceClass(pace: string): keyof typeof paceLabels {
  return Object.hasOwn(paceLabels, pace) ? pace as keyof typeof paceLabels : "idle";
}

function pacePill(pace: string): string {
  const state = paceClass(pace);
  return `<span class="pill ${state}">${paceLabels[state]}</span>`;
}

// The same renderer runs on the server and in the browser after a live refresh.
function renderReport(report: QuotaReport): string {
  const sources = new Map([
    ["local-logs", "Local logs"], ["snapshot-file", "Snapshot file"], ["demo", "Demo"],
  ]);
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const percent = (value: number) => Number.isFinite(value) ? `${number.format(value)}%` : "—";
  const position = (value: number) => Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const duration = (ms: number) => {
    if (!Number.isFinite(ms)) return "—";
    if (ms <= 0) return "Now";
    if (ms < 60_000) return "&lt;1m";
    const minutes = Math.ceil(ms / 60_000);
    const days = Math.floor(minutes / 1_440);
    const hours = Math.floor((minutes % 1_440) / 60);
    const rest = minutes % 60;
    return [days && `${days}d`, hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(" ");
  };

  const windows = report.providers.flatMap((provider) => provider.windows);
  // Summing windows could count the same tokens twice.
  const tokens = report.providers.map((provider) => provider.totalTokens)
    .filter((value): value is number => value != null && Number.isFinite(value));
  const generated = new Date(report.generatedAt);
  const timestamp = Number.isFinite(generated.getTime())
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
        .format(generated) + " UTC"
    : "Unavailable";

  const providers = report.providers.map((provider) => `
    <article class="provider">
      <header class="provider-header">
        <div>
          <h3>${escapeHtml(provider.displayName)}</h3>
          <p>${[provider.plan, sources.get(provider.source)].filter(Boolean).map((value) => escapeHtml(value!)).join(" · ")}</p>
        </div>
        ${pacePill(provider.worstPace)}
      </header>
      ${provider.windows.length ? `<ul class="windows">${provider.windows.map((window) => `
        <li class="window ${paceClass(window.pace)}">
          <div class="window-heading">
            <h4>${escapeHtml(window.label)}</h4>
            <span class="window-pace">${paceLabels[paceClass(window.pace)]}</span>
          </div>
          <div class="readings">
            <div><strong>${percent(window.usedPercent)}</strong> used</div>
            <div><b>${percent(window.elapsedPercent)}</b> elapsed</div>
          </div>
          <div class="track" aria-hidden="true">
            <span class="fill" style="width:${position(window.usedPercent)}%"></span>
            <span class="marker" style="--elapsed:${position(window.elapsedPercent)}%"></span>
          </div>
          <dl class="details">
            <div><dt>Projected end</dt><dd>${percent(window.projectedEndPercent)}</dd></div>
            <div><dt>Resets in</dt><dd>${duration(window.remainingMs)}</dd></div>
            <div><dt>Exhaustion ETA</dt><dd>${window.etaExhaustionMs == null ? "—" : duration(window.etaExhaustionMs)}</dd></div>
            <div><dt>Safe budget</dt><dd>${Number.isFinite(window.safeHourlyBudgetPercent) ? `${percent(window.safeHourlyBudgetPercent)}/h` : "—"}</dd></div>
          </dl>
        </li>`).join("")}</ul>` : '<p class="empty-windows">No quota windows.</p>'}
      ${provider.notes ? `<p class="provider-notes">${escapeHtml(provider.notes)}</p>` : ""}
    </article>`).join("");

  return `
    <div class="overview">
      <h1>Quota overview</h1>
      <p>Snapshot <time datetime="${escapeHtml(report.generatedAt)}">${timestamp}</time></p>
    </div>
    <dl class="kpis" aria-label="Quota summary">
      <div><dt>Providers</dt><dd>${report.providers.length}</dd></div>
      <div><dt>Active Windows</dt><dd>${windows.filter((window) => window.remainingMs > 0).length}</dd></div>
      <div><dt>Hottest Pace</dt><dd>${pacePill(report.overallPace)}</dd></div>
      <div><dt>Total Tokens</dt><dd>${tokens.length ? number.format(tokens.reduce((total, value) => total + value, 0)) : "—"}</dd></div>
    </dl>
    ${report.warnings.length ? `<section class="warnings" aria-labelledby="warnings-heading">
      <h2 id="warnings-heading">Warnings</h2>
      <ul>${report.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>
    </section>` : ""}
    <section aria-labelledby="providers-heading">
      <div class="section-heading">
        <h2 id="providers-heading">Provider windows</h2>
        ${windows.length ? `<div class="legend">
          <span><i class="legend-fill" aria-hidden="true"></i>Quota used</span>
          <span><i class="legend-marker" aria-hidden="true"></i>Time elapsed</span>
        </div>` : ""}
      </div>
      <div class="providers">${providers || '<p class="empty-windows">No providers found. Load a quota snapshot or try demo mode.</p>'}</div>
    </section>`;
}

const styles = `
  :root {
    color-scheme: dark;
    --page: #101520;
    --top: #141a26;
    --surface: #19212e;
    --raised: #263345;
    --track: #354357;
    --line: #364356;
    --fg: #f0f3f9;
    --muted: #b6c1d2;
    --focus: #a7c7ff;
    --idle: #bdc9dc;
    --cool: #91daca;
    --on-pace: #abcaff;
    --hot: #f5cd80;
    --critical: #ffae83;
    --exhausted: #ff9eab;
    --marker: #f0f3f9;
    --marker-edge: #101520;
    font: 100%/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --page: #eef2f8;
    --top: #f7f9fd;
    --surface: #fafbfd;
    --raised: #e2eaf5;
    --track: #dce5f1;
    --line: #c1ccdc;
    --fg: #202b3c;
    --muted: #46566c;
    --focus: #154e9e;
    --idle: #4a5a70;
    --cool: #096153;
    --on-pace: #215398;
    --hot: #7a4e0b;
    --critical: #993d18;
    --exhausted: #9c2e48;
    --marker: #202b3c;
    --marker-edge: #fafbfd;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--page); color: var(--fg); overflow-wrap: anywhere; }
  h1, h2, h3, h4, p, dl, dd { margin: 0; }
  .shell { width: min(100% - 3rem, 76rem); margin-inline: auto; }
  .topbar { background: var(--top); border-bottom: 1px solid var(--line); }
  .toolbar {
    min-height: 4.5rem; display: flex; align-items: center; justify-content: space-between;
    flex-wrap: wrap; gap: .75rem; padding-block: .75rem;
  }
  .identity, .actions, .brand, .legend, .legend span {
    display: flex; align-items: center; flex-wrap: wrap; gap: .75rem;
  }
  .brand { font-size: 1.125rem; font-weight: 720; gap: .5rem; }
  .brand-mark {
    display: inline-block; width: 1.5rem; height: 1.5rem; border: 1px solid var(--focus); border-radius: .375rem;
    background:
      linear-gradient(var(--focus), var(--focus)) 5px 13px / 3px 4px,
      linear-gradient(var(--focus), var(--focus)) 9px 10px / 3px 7px,
      linear-gradient(var(--focus), var(--focus)) 13px 6px / 3px 11px;
    background-repeat: no-repeat;
  }
  button {
    min-height: 44px; padding: .5rem .875rem; border: 1px solid var(--line); border-radius: .5rem;
    background: var(--surface); color: var(--fg); font: inherit; font-size: .875rem; font-weight: 650;
    cursor: pointer;
  }
  button:hover, button:active { background: var(--raised); }
  #theme-toggle[aria-pressed="true"] { border-color: var(--focus); background: var(--raised); }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  button:disabled { cursor: progress; color: var(--muted); }
  .refresh-status:empty { display: none; }
  .refresh-status { padding-bottom: .75rem; color: var(--muted); font-size: .875rem; }
  .idle { --pace: var(--idle); }
  .cool { --pace: var(--cool); }
  .on_pace { --pace: var(--on-pace); }
  .hot { --pace: var(--hot); }
  .critical { --pace: var(--critical); }
  .exhausted { --pace: var(--exhausted); }
  .pill {
    display: inline-flex; align-items: center; gap: .45rem; width: fit-content; padding: .2rem .65rem;
    border-radius: 2rem; background: var(--raised); color: var(--pace); font-size: .875rem; font-weight: 700;
  }
  .pill::before { content: ""; width: .42rem; height: .42rem; border-radius: 50%; background: currentColor; }
  main { padding-block: 2.5rem 3rem; }
  .overview, .section-heading {
    display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem 1rem;
  }
  .overview { margin-bottom: 1.25rem; }
  h1 { font-size: 2rem; font-weight: 720; line-height: 1.2; letter-spacing: -.035em; }
  h2 { font-size: 1.25rem; line-height: 1.35; letter-spacing: -.015em; }
  h3 { font-size: 1.125rem; line-height: 1.35; }
  h4 { font-size: 1rem; }
  .overview p, .provider-header p, dt, .legend, .provider-notes, .readings { color: var(--muted); font-size: .875rem; }
  .kpis {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px;
    overflow: hidden; border: 1px solid var(--line); border-radius: .75rem;
    background: var(--line); margin-bottom: 2rem;
  }
  .kpis > div { background: var(--surface); padding: .875rem 1.25rem; }
  .kpis dd {
    min-height: 2.25rem; display: flex; align-items: center; margin-top: .25rem;
    font-size: 1.5rem; font-weight: 720; letter-spacing: -.025em;
  }
  .kpis .pill { letter-spacing: normal; }
  dd, .readings { font-variant-numeric: tabular-nums; }
  .section-heading { margin-bottom: .75rem; }
  .legend span { gap: .4rem; }
  .legend-fill { width: .875rem; height: .5rem; border-radius: .2rem; background: var(--on-pace); }
  .legend-marker { width: .1875rem; height: .875rem; border-radius: .125rem; background: var(--marker); }
  .providers { display: grid; gap: .875rem; }
  .provider, .warnings { background: var(--surface); border: 1px solid var(--line); border-radius: .75rem; }
  .provider-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: .75rem;
    padding: .875rem 1.25rem; border-bottom: 1px solid var(--line);
  }
  .provider-header p { margin-top: .125rem; }
  .provider-header .pill { flex: 0 0 auto; }
  .windows {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
    list-style: none; margin: 0; padding: 0; gap: 1px; background: var(--line);
  }
  .provider { overflow: hidden; }
  .window { container-type: inline-size; min-width: 0; background: var(--surface); padding: 1rem 1.25rem 1.125rem; }
  .window-heading, .readings {
    display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: .25rem 1rem;
  }
  .window-pace { font-size: .875rem; font-weight: 700; color: var(--pace); }
  .readings { margin-top: .45rem; }
  .readings strong { color: var(--fg); font-size: 1.5rem; }
  .readings b { color: var(--fg); font-weight: 650; }
  .track { position: relative; height: .625rem; margin-block: .45rem 1rem; border-radius: 1rem; background: var(--track); }
  .fill { display: block; height: 100%; background: var(--pace); border-radius: inherit; }
  .marker {
    position: absolute; inset-block: -.1875rem; left: clamp(2px, var(--elapsed), calc(100% - 2px));
    width: .1875rem; transform: translateX(-50%); border-radius: .125rem;
    background: var(--marker); box-shadow: 0 0 0 1px var(--marker-edge);
  }
  .details { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .5rem .75rem; }
  .details dd { font-weight: 650; margin-top: .125rem; }
  .empty-windows, .provider-notes { padding: .75rem 1.25rem; color: var(--muted); }
  .provider-notes { border-top: 1px solid var(--line); }
  .providers > .empty-windows {
    background: var(--surface); border: 1px solid var(--line); border-radius: .75rem;
  }
  .warnings { margin-bottom: 1.5rem; padding: .875rem 1.25rem; }
  .warnings h2 { color: var(--hot); }
  .warnings ul { padding-inline-start: 1.25rem; margin: .25rem 0 0; }
  @container (max-width: 29rem) {
    .details { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 48rem) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 34rem) {
    .shell { width: calc(100% - 2rem); }
    main { padding-block: 1.5rem 2rem; }
    .overview { margin-bottom: 1rem; }
    .kpis { margin-bottom: 1.5rem; }
    .provider-header, .window, .kpis > div { padding-inline: 1rem; }
  }
`;

const favicon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23192230'/%3E%3Cpath d='M8 24v-6m8 6V13m8 11V8' stroke='%23abcaff' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E";

export function renderDashboardHtml(report: QuotaReport, options?: DashboardOptions): string {
  const liveApiUrl = options?.liveApiUrl;
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ai-quota</title>
  <link rel="icon" type="image/svg+xml" href="${favicon}">
  <style>${styles}</style>
</head>
<body>
  <header class="topbar">
    <div class="toolbar shell">
      <div class="identity">
        <span class="brand"><i class="brand-mark" aria-hidden="true"></i>ai-quota</span>
        <span id="overall-pace" role="group" aria-label="Overall pace">${pacePill(report.overallPace)}</span>
      </div>
      <div class="actions">
        ${liveApiUrl ? `<button type="button" id="refresh" data-api-url="${escapeHtml(liveApiUrl)}">Refresh</button>` : ""}
        <button type="button" id="theme-toggle" aria-pressed="false">Light theme</button>
      </div>
    </div>
    <p id="refresh-status" class="refresh-status shell" role="status"></p>
  </header>
  <main class="shell" id="report">${renderReport(report)}</main>
  <script>
    const root = document.documentElement;
    const toggle = document.getElementById("theme-toggle");
    const reportRegion = document.getElementById("report");
    const overallPace = document.getElementById("overall-pace");

    function applyTheme(theme) {
      root.dataset.theme = theme;
      toggle.setAttribute("aria-pressed", String(theme === "light"));
    }

    try {
      if (localStorage.getItem("ai-quota-theme") === "light") applyTheme("light");
    } catch {}
    toggle.addEventListener("click", () => {
      const theme = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(theme);
      try { localStorage.setItem("ai-quota-theme", theme); } catch {}
    });

    const refresh = document.getElementById("refresh");
    if (refresh) {
      const paceLabels = ${JSON.stringify(paceLabels)};
      ${escapeHtml.toString()}
      ${paceClass.toString()}
      ${pacePill.toString()}
      ${renderReport.toString()}
      const status = document.getElementById("refresh-status");
      refresh.addEventListener("click", async () => {
        refresh.disabled = true;
        status.textContent = "Refreshing quota…";
        try {
          const url = new URL(refresh.dataset.apiUrl, location.href);
          if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) throw new Error();
          const response = await fetch(url, { cache: "no-store", redirect: "error" });
          if (!response.ok) throw new Error();
          const next = await response.json();
          if (next.schemaVersion !== 1 || next.tool !== "ai-quota") throw new Error();
          reportRegion.innerHTML = renderReport(next);
          overallPace.innerHTML = pacePill(next.overallPace);
          status.textContent = "Quota refreshed.";
        } catch {
          status.textContent = "Could not refresh quota. Try again.";
        } finally {
          refresh.disabled = false;
        }
      });
    }
  </script>
</body>
</html>`;
}
