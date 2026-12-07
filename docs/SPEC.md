# ai-quota — Architecture & Worker Contract

`ai-quota` is a zero-runtime-dependency, local-first multi-provider AI subscription quota & burn-pacing CLI + web dashboard for Claude, Codex, and Gemini.

## Core Design Rules

1. **Zero runtime dependencies (`dependencies: {}`):** Node 22+ built-ins only (`node:http`, `node:fs`, `node:path`, `node:os`, `node:util`, `node:test`, `node:assert/strict`).
2. **Privacy & local-first:** Never sends telemetry or calls cloud APIs; reads only local CLI session logs (when present), local JSON snapshots, or `--demo` fixtures.
3. **Commercial-grade Light & Dark Web UI:** Zero external CDN requests, strict CSP, zero dark-mode white leaks, `>= 4.5:1` contrast, `>= 40px` mobile tap targets, inline SVG favicon (must pass `ui-gate --fail-on-warn`!).
4. **ESM `.js` extensions:** All relative TypeScript imports must use `.js` extensions.

## Module Ownership

- `src/types.ts` — Shared immutable contract (already on `main`).
- `src/pacing.ts` — Pure pacing & burn-rate math (`evaluateWindowPace`, `evaluateReport`, `worstPace`, `formatDuration`).
- `src/collectors.ts` — Local log parsers (Claude Code JSONL token usage, Codex session JSONL token usage, Gemini local stats), snapshot JSON loader (`--input <file>`), and realistic `--demo` multi-provider generator.
- `src/server.ts` — Localhost HTTP server (`127.0.0.1`) serving `/` (HTML dashboard) and `/api/quota` (JSON report) with clean shutdown.
- `src/cli.ts` — Executable CLI (`#!/usr/bin/env node`): `status` (default), `serve`, `--demo`, `--input <file>`, `--json`, `--statusline`, `--port <n>`, `--help`, `--version`.
- `src/index.ts` — Public library exports.
- `src/format.ts` — Crisp terminal renderer (`formatTerminalReport`, `formatStatusline`) with clean progress bars and pacing labels.
- `src/dashboard.ts` — Zero-CDN standalone Dark/Light HTML dashboard (`renderDashboardHtml(report: QuotaReport, options?: { liveApiUrl?: string }): string`).
- `skills/ai-quota/SKILL.md` — Drop-in Agent Skill.
- `README.md` — Sharp, engineering-first open-source README.
