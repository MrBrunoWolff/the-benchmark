import { readdirSync, readFileSync, lstatSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isBudgetAbort } from '../../harness/pi-extension.mjs';
import { parseCheckReport, summarizeChecks } from './checks.mjs';

export function walkFiles(root, { limit = 800, depth = 0, excludeRoot } = {}) {
  if (!existsSync(root) || depth > 7) return [];
  const found = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || excludeRoot?.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(path, { limit: limit - found.length, depth: depth + 1 }));
    else if (entry.isFile()) found.push(path);
    if (found.length >= limit) break;
  }
  return found.slice(0, limit);
}
export function readJson(path) {
  try {
    if (lstatSync(path).size > 10 * 1024 * 1024) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch { return null; }
}
const duration = timing => timing?.finished_at && timing?.started_at
  ? Math.max(0, (Date.parse(timing.finished_at) - Date.parse(timing.started_at)) / 1000) : null;

export function taskResults(directory) {
  const trials = [];
  // Each Harbor trial has one direct result. Artifact volume must never truncate the score.
  const job = join(directory, 'job');
  if (!existsSync(job)) return trials;
  for (const entry of readdirSync(job, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(job, entry.name, 'result.json');
    if (!existsSync(file) || !lstatSync(file).isFile()) continue;
    const result = readJson(file);
    if (!result?.trial_name) continue;
    const rewards = result.verifier_result?.rewards;
    const reward = rewards?.reward ?? null;
    let error = result.exception_info;
    const transcriptPath = file.replace(/result.json$/, 'agent/pi.txt');
    let budgetExhausted = false;
    let outputBudgetExhausted = false;
    let lastStopReason = null;
    let thinkingObserved = false;
    let requestReasoningEffort = null;
    let budgetTermination = null;
    const toolErrors = [];
    try {
      const transcript = readFileSync(transcriptPath, 'utf8');
      for (const line of transcript.split('\n')) {
        let event; try { event = JSON.parse(line); } catch { continue; }
        if (event?.type === 'benchmark_budget') { budgetExhausted = true; budgetTermination = event.termination ?? null; }
        if (event?.type === 'benchmark_request') requestReasoningEffort = event.reasoningEffort ?? null;
        if (event?.type === 'message_end' && event.message?.role === 'assistant') {
          lastStopReason = event.message.stopReason ?? event.message.rawStopReason ?? null;
          if (event.message.stopReason === 'length' || event.message.rawStopReason === 'length') outputBudgetExhausted = true;
          if (Array.isArray(event.message.content) && event.message.content.some(c => c.type === 'thinking' && typeof c.thinking === 'string' && c.thinking.trim())) thinkingObserved = true;
        }
        if (event?.type === 'tool_execution_end' && event.isError) {
          toolErrors.push({ tool: event.toolName, message: (event.result?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').slice(0, 500) });
        }
        if (event?.type === 'message_end' && event.message?.stopReason === 'error') {
          if (!isBudgetAbort(event.message.errorMessage, budgetTermination)) {
            error = { exception_type: 'ModelRequestError', exception_message: event.message.errorMessage || 'Model request failed' };
          }
        }
      }
    } catch {}
    const setupError = error && error.exception_type !== 'ModelRequestError' && !result.agent_execution?.started_at;
    const status = setupError ? 'setup_error' : error ? 'error' : reward === 1 ? 'passed' : reward === 0 ? 'failed' : 'ungraded';
    const verifierReport = readJson(file.replace(/result.json$/, 'verifier/check-results.json'));
    const checks = verifierReport
      ? parseCheckReport(verifierReport)
      : parseCheckReport(readJson(file.replace(/result.json$/, 'verifier/check-replay.json')), 'artifact-replay');
    trials.push({
      id: result.trial_name, task: result.task_name, status, reward,
      checks,
      seconds: duration(result.agent_execution), setupSeconds: duration(result.environment_setup),
      inputTokens: result.agent_result?.n_input_tokens ?? null,
      outputTokens: result.agent_result?.n_output_tokens ?? null,
      budgetExhausted, outputBudgetExhausted, lastStopReason, thinkingObserved, requestReasoningEffort, toolErrors: toolErrors.slice(-5),
      error: error ? { type: error.exception_type, message: error.exception_message } : null,
      checksum: result.task_checksum, agentVersion: result.agent_info?.version,
      resultFile: relative(directory, file),
    });
  }
  return trials.sort((a, b) => a.id.localeCompare(b.id));
}
export function summarize(trials, expected) {
  const passed = trials.filter(t => t.status === 'passed').length;
  const setupErrors = trials.filter(t => t.status === 'setup_error').length;
  const attempted = trials.filter(t => ['passed', 'failed'].includes(t.status)).length;
  const median = values => {
    const ordered = values.filter(v => v != null).sort((a, b) => a - b);
    if (!ordered.length) return null;
    const mid = Math.floor(ordered.length / 2);
    return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
  };
  const sumKnown = key => trials.some(t => t[key] != null) ? trials.reduce((sum, t) => sum + (t[key] ?? 0), 0) : null;
  return { expected, completed: trials.length, passed, failed: trials.filter(t => t.status === 'failed').length,
    setupErrors, errors: trials.filter(t => t.status === 'error').length,
    successRate: trials.length && expected ? passed / expected : null,
    gradedRate: attempted ? passed / attempted : null,
    checks: summarizeChecks(trials, expected),
    medianSeconds: median(trials.map(t => t.seconds)), inputTokens: sumKnown('inputTokens'), outputTokens: sumKnown('outputTokens'),
  };
}

export function parseSpeedOutput(output) {
  // The CLI emits one pretty-printed JSON object after its human-readable log.
  const marker = output.lastIndexOf('\n{\n');
  try { return JSON.parse(output.slice(marker + 1)); } catch { return null; }
}
