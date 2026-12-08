# ai-quota

Token totals don't answer the only question that matters mid-sprint: **am I going to hit a rate limit before this window resets?**

`ai-quota` tracks 5-hour rolling and 7-day subscription windows across **Claude, Codex, and Gemini** from one local CLI, shell statusline, or localhost dashboard — comparing actual quota burned against elapsed window time so you know when to throttle down or shift work to another provider.

```text
$ npx --yes --package=@jordnlvr/ai-quota -- ai-quota --statusline
Claude 48% (hot) | Codex 54% (on_pace) | Gemini 22% (cool)

$ npx --yes --package=@jordnlvr/ai-quota -- ai-quota --demo
Claude (Max) · HOT
  5h  ██████████░░░░░░░░░░  48% used (40% elapsed) · Hot · resets 3h · ETA 2h 10m · safe 17.3%/h
  7d  ████████░░░░░░░░░░░░  38% used (57% elapsed) · Cool · resets 3d · safe 0.9%/h

Codex (Pro) · HOT
  5h  ███████████░░░░░░░░░  54% used (60% elapsed) · On pace · resets 2h · safe 23.0%/h
  7d  ██████████░░░░░░░░░░  52% used (43% elapsed) · Hot · resets 4d · ETA 2d 18h · safe 0.5%/h
```

### Localhost Dashboard (`npx --yes --package=@jordnlvr/ai-quota -- ai-quota serve --demo`)

The bar shows quota used; the vertical tick shows how far through the reset window you are. If the bar passes the tick, you're burning hot.

![ai-quota dashboard in light mode](./assets/dashboard-light.png)

<details>
<summary>Dark theme preview</summary>

![ai-quota dashboard in dark mode](./assets/dashboard-dark.png)

</details>

---

### How pacing works

Instead of just printing raw token numbers, every window gets four live signals:
1. **Burn ratio:** `% used ÷ % elapsed`. Under `0.7` is `cool`; `0.7–1.15` is `on_pace`; projected over `100%` is `hot`; projected over `120%` or `>= 90%` used is `critical`.
2. **Projected end-of-window %:** Where you'll land at reset if you keep going at your current pace.
3. **Exhaustion ETA:** Time left before you hit 100% at the current rate.
4. **Safe hourly budget:** Exact `%/hour` headroom remaining until reset.

### Local-first, zero cloud account

- Reads local CLI session logs (`~/.claude/projects`, `~/.codex/sessions`, `~/.gemini/tmp`) when present, accepts a local JSON snapshot (`--input quota.json`), or runs realistic sample data (`--demo`).
- Zero runtime dependencies (`dependencies: {}`), zero telemetry, zero external CDN calls in the dashboard.
- Commands: `ai-quota` (terminal summary), `ai-quota serve --port 4318` (dashboard + `/api/quota`), `--statusline` (tmux/Starship prompt), `--json` (scripting), and [`skills/ai-quota/SKILL.md`](./skills/ai-quota/SKILL.md) for pre-flight agent checks.

---

[![CI](https://github.com/jordnlvr/ai-quota/actions/workflows/ci.yml/badge.svg)](https://github.com/jordnlvr/ai-quota/actions/workflows/ci.yml) · MIT License · Node 22+ · 0 runtime deps
