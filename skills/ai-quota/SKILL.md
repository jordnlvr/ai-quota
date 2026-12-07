---
name: ai-quota
description: Check local Claude, Codex, and Gemini quota pacing before launching a heavy multi-agent session or choosing a provider for a long batch.
---

# Check quota before launching agents

Run `ai-quota --json` for planning or `ai-quota --statusline` for a quick glance. If you have a local snapshot, pass `--input <file>`. Demo output is sample data.

1. For each candidate provider, inspect every window's `pace`, `remainingMs`, `etaExhaustionMs`, and `safeHourlyBudgetPercent`. A statusline is a summary. Use JSON when a short and a weekly window can constrain the same run.
2. Prefer a provider whose windows can support the planned load. When a window is hot or critical, reduce concurrency, split the batch, or use a provider with more headroom. Defer work on an exhausted window until reset.
3. Report the limiting provider and window, reset time, and the proposed launch plan. Check warnings and freshness. Treat absent usage as unknown capacity.
