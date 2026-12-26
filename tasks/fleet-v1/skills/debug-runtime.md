---
name: debug-runtime
description: Diagnose a reproducible or intermittent defect, isolate its cause and verify a fix in the affected runtime. Use for regressions, flaky tests and unexpected behavior.
---

# Find the first wrong observation

1. Capture expected and observed behavior, version, inputs and environment.
   Reproduce on the affected surface. Reduce the trigger while keeping the same
   failure signature. For intermittent failures, record failures per attempt,
   timing and seed. Keep sensitive inputs out of logs and fixtures.
2. Build a fast feedback loop. Compare a known-good case, replay a sanitized
   event, control the clock or drive the real UI. Confirm the check fails on
   the broken version for the right reason. If a proxy is all you can run,
   record what it cannot prove.
3. Trace the path between the last correct state and first wrong one. For each
   plausible cause, predict a distinguishing observation. Probe the boundary
   that rules out the most alternatives. For example, compare a response with
   the state rendered after a second request finishes to distinguish stale
   data from out-of-order delivery.
4. If evidence contradicts a theory, remove your speculative changes. If stuck,
   change the observation point or compare revisions in isolation. Report the
   missing reproduction conditions when the evidence runs out.
5. For a requested fix, capture a durable regression at the closest stable
   interface when practical. Correct the demonstrated cause, remove temporary
   probes and rerun the original trigger in the same runtime plus a nearby
   unaffected case. Repeat flaky scenarios under comparable conditions.

For diagnosis alone, stop before modifying the product. Report the trigger,
causal evidence, before/after results and any uncertainty. A clean sample of
intermittent runs gives a failure rate estimate, not proof of elimination.
