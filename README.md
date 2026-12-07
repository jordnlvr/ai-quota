# ai-quota

[![CI](https://github.com/jordnlvr/ai-quota/actions/workflows/ci.yml/badge.svg)](https://github.com/jordnlvr/ai-quota/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-337733.svg)](https://nodejs.org/)
![Zero Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-337733.svg)

**See which AI subscription will run out before it resets.** Running Claude, Codex, and Gemini in parallel makes raw token totals hard to act on. Spending 42% of a quota early in a five-hour window means something different from spending it just before reset. ai-quota compares quota used with time elapsed, projects end-of-window usage, and shows how much you can spend per hour until reset.

Check headroom from your terminal, a shell statusline, or a local dark/light dashboard. ai-quota reads local CLI logs where available or accepts a JSON snapshot. It needs no cloud account and sends no telemetry.

![ai-quota dashboard](./assets/dashboard-dark.png)

## Quickstart

Requires Node.js 22 or later.

```sh
npx ai-quota --demo                # Sample terminal report
npx ai-quota serve --demo          # Open the localhost URL printed by the CLI
npx ai-quota --statusline          # One line for tmux, Starship, or a shell prompt
npx ai-quota --input quota.json    # Read a local JSON snapshot
```

The dashboard bar shows quota used. The vertical marker shows how far the reset window has elapsed. The projection and exhaustion ETA assume the current burn rate continues. Reset countdowns and estimates reflect the latest snapshot. Use **Refresh** in the local server to update them.

## Pacing states

- **Idle** (`idle`) — No observed burn yet.
- **Cool** (`cool`) — Usage is behind elapsed time.
- **On pace** (`on_pace`) — Usage is broadly tracking elapsed time.
- **Hot** (`hot`) — Usage is ahead of elapsed time.
- **Critical** (`critical`) — The burn rate puts the window at serious risk of early exhaustion.
- **Exhausted** (`exhausted`) — The quota has been used up.

## CLI

- `status` (default) prints the terminal report.
- `serve` starts the localhost dashboard and JSON endpoint at `/api/quota`.
- `--demo` uses sample data.
- `--input <file>` loads a local quota snapshot.
- `--json` emits the structured report.
- `--statusline` emits one compact, newline-free line.
- `--port <n>` sets the dashboard port for `serve`.
- `--help` and `--version` show usage and version information.

## Agent Skill

Copy the [`skills/ai-quota`](skills/ai-quota/) directory into your agent's skills directory. The [skill](skills/ai-quota/SKILL.md) checks pacing before heavy multi-agent runs and identifies the provider window that limits concurrency or timing.

## Develop

```sh
npm ci
npm run typecheck
npm run build
npm test
```
