---
name: engineering-rigor
description: Plan and verify a risky feature, migration or cross-module refactor in small behavioral steps. Skip routine edits, isolated bug diagnosis and benchmark tuning.
---

# Verify a change in slices

Start from the outcome a caller can observe. Trace one real input through the public
interface to its effect. Identify the compatibility contract, affected callers,
and the most consequential assumption. Check that assumption before expanding scope.

- For a feature, exercise a thin end-to-end path first. When a cheap test exists,
  watch it fail for the expected reason, implement just that behavior and rerun it.
  Choose the next case from what you learned. Prefer stable public seams over
  assertions about private calls or file structure.
- For a refactor, characterize current behavior first. Include a failure path.
  Look for complexity that can move behind a smaller interface. Delete duplication
  only when callers share the same invariant.
- For a migration, inventory readers and writers. Make the transition compatible,
  move callers in verifiable groups, then check for remaining consumers before
  removing the old path. Preserve a recovery path for persistent data.
- When competing designs have materially different risks, compare the smallest
  reversible probes against the same acceptance case. Discard unused scaffolding.

After each slice, run the narrowest check that could disprove it. If it fails,
isolate the cause before extending the change. Keep unrelated edits intact.
Finish with the project's applicable gates and exercise the actual user flow.
For example, a successful build cannot establish that focus returns after closing
a dialog. Check that interaction using the keyboard.

Report the outcome, evidence, remaining uncertainty and any unverified surfaces.
A slice is a validation boundary. Follow the caller's own commit and release scope.
