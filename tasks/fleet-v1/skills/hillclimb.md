---
name: hillclimb
description: Iteratively optimize a measurable target such as latency, bundle size or token cost using controlled experiments. Use when improvement requires repeated measurements.
---

# Improve one metric

Define the workload, metric, unit, direction, target and budget. Keep correctness
and relevant secondary limits explicit. Use the caller's constraints. When none
are given, start with a short bounded run and state the stopping rule. Respect
cost and external action permissions.

1. Record the starting revision and local changes. Fix input, tool versions,
   build mode, concurrency and warm/cold cache policy. Confirm the workload
   exercises the reported bottleneck. Repeat noisy measurements and record
   spread and sample count. A deterministic byte count needs only one build
   if reproducibility is established.
2. Profile before editing. Select a cause with a predicted effect. Change one
   variable and repeat the same measurement and behavior checks. For small
   effects interleave baseline and candidate runs to detect drift.
3. Log each trial with hypothesis, previous value, candidate value, variability,
   guardrails and decision. Keep a change only if the gain clears noise and
   guardrails hold. Undo only your rejected trial, preserving prior wins and
   unrelated work. Recheck the baseline if isolation is uncertain.
4. Stop at target, budget, or when no credible low-cost hypothesis remains.
   Recheck the combined result against the original workload and a representative
   second case. Explain any mismatch or tradeoff.

Report the command, baseline, final value, absolute difference, relative change
when the baseline is nonzero, and kept/rejected trials. For token cost, include
plugin overhead and cache pricing when known. Compare equivalent completed tasks
and report quality regressions, retries and tool calls alongside token counts.
