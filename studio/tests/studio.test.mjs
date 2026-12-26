import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ROOT, parseConfig, localEndpoint, containerEndpoint, harborConfig } from '../lib/config.mjs';
import { summarize, taskResults, parseSpeedOutput } from '../lib/results.mjs';
import { RunManager, discoverModels } from '../lib/runner.mjs';
import { createActions } from '../actions.mjs';
import { startServer } from '../server.mjs';

test('local-only configuration rejects remote URLs, credentials, cloud IDs and invalid budgets', () => {
  for (const endpoint of ['https://example.com', 'http://localhost.example.com', 'file:///tmp/a', 'http://user:secret@localhost:1234', 'http://localhost:1234/other', 'http://localhost:1234?key=secret']) assert.throws(() => localEndpoint(endpoint));
  assert.equal(localEndpoint('http://localhost:11434/v1/'), 'http://localhost:11434');
  assert.equal(containerEndpoint('http://127.0.0.1:1234/v1'), 'http://host.docker.internal:1234/v1');
  assert.throws(() => parseConfig({ kind: 'tasks', model: 'muse', maxTokens: 4096, contextWindow: 4096 }));
  assert.throws(() => parseConfig({ kind: 'tasks', model: 'muse', repeats: 0 }));
  assert.throws(() => parseConfig({ kind: 'tasks', model: 'muse', tasks: ['unknown'] }));
  assert.equal(parseConfig({ kind: 'tasks', model: 'muse', maxTokens: 32768, contextWindow: 131072 }).maxTokens, 32768);
  assert.throws(() => parseConfig({ kind: 'tasks', model: 'muse', maxTokens: 32769 }));
  assert.throws(() => parseConfig({ kind: 'tasks', model: 'muse', maxTokens: 32768, contextWindow: 32768 }));
});

test('Harbor jobs use separate attempts, fixed budgets, no retries and the exact selected endpoint', () => {
  const config = parseConfig({ kind: 'tasks', model: 'future-model:8b', endpoint: 'http://localhost:1234', repeats: 3, tasks: ['csv-parser'], maxTurns: 7 });
  const job = harborConfig(config, 'example');
  assert.equal(job.n_attempts, 3); assert.equal(job.n_concurrent_trials, 1);
  assert.equal(job.agents[0].kwargs.max_turns, 7);
  assert.equal(job.agents[0].env.OPENAI_BASE_URL, 'http://host.docker.internal:1234/v1');
  assert.equal(job.agents[0].model_name, 'openai/future-model:8b');
  assert.equal(job.retry.max_retries, 0);
  assert.equal(job.tasks.length, 1);
});

test('grading distinguishes self-reported completion, failures, missing grades and setup errors', () => {
  const root = mkdtempSync(join(tmpdir(), 'benchmark-results-'));
  try {
    const samples = [
      ['pass', { verifier_result: { rewards: { reward: 1 } }, agent_result: { n_input_tokens: 300, n_output_tokens: 50 } }],
      ['fail', { verifier_result: { rewards: { reward: 0 } } }],
      ['self-reported', {}],
      ['setup', { exception_info: { exception_type: 'BuildError', exception_message: 'broken image' } }],
      ['timeout', { exception_info: { exception_type: 'AgentTimeoutError', exception_message: 'budget' }, agent_execution: { started_at: '2026-10-06T00:00:00Z' } }],
    ];
    for (const [id, fields] of samples) {
      mkdirSync(join(root, 'job', id), { recursive: true });
      writeFileSync(join(root, 'job', id, 'result.json'), JSON.stringify({ trial_name: id, task_name: 'task', ...fields }));
    }
    mkdirSync(join(root, 'job', 'request-error', 'agent'), { recursive: true });
    writeFileSync(join(root, 'job', 'request-error', 'result.json'), JSON.stringify({ trial_name: 'request-error', verifier_result: { rewards: { reward: 0 } } }));
    writeFileSync(join(root, 'job', 'request-error', 'agent', 'pi.txt'), JSON.stringify({ type: 'message_end', message: { stopReason: 'error', errorMessage: 'Connection error.' } }));
    const trials = taskResults(root), stats = summarize(trials, 6);
    assert.equal(trials.find(t => t.id === 'self-reported').status, 'ungraded');
    assert.equal(stats.successRate, 1 / 6); assert.equal(stats.gradedRate, 1 / 2); assert.equal(stats.setupErrors, 1); assert.equal(stats.errors, 2);
    assert.equal(trials.find(t => t.id === 'request-error').status, 'error');
    assert.equal(stats.inputTokens, 300); assert.equal(stats.outputTokens, 50);
    assert.equal(summarize([], 3).successRate, null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('output truncation stays distinct from turn limits, verifier failure and gateway errors', () => {
  const root = mkdtempSync(join(tmpdir(), 'benchmark-truncation-'));
  try {
    const add = (id, reward, events) => {
      const dir = join(root, 'job', id); mkdirSync(join(dir, 'agent'), { recursive: true });
      writeFileSync(join(dir, 'result.json'), JSON.stringify({ trial_name: id, verifier_result: { rewards: { reward } } }));
      writeFileSync(join(dir, 'agent', 'pi.txt'), events.map(e => JSON.stringify(e)).join('\n'));
    };
    const length = { type: 'message_end', message: { role: 'assistant', stopReason: 'length', content: [], usage: { output: 2048 } } };
    add('truncated', 0, [
      { type: 'tool_execution_end', toolName: 'read', isError: true, result: { content: [{ type: 'text', text: 'EISDIR' }] } }, length,
    ]);
    add('recovered', 1, [length, { type: 'message_end', message: { role: 'assistant', stopReason: 'stop' } }]);
    add('gateway', 0, [{ type: 'message_end', message: { role: 'assistant', stopReason: 'error', errorMessage: '500: missing function_calls wrapper' } }]);
    const trials = taskResults(root), truncated = trials.find(t => t.id === 'truncated');
    assert.equal(truncated.status, 'failed'); assert.equal(truncated.outputBudgetExhausted, true);
    assert.equal(truncated.budgetExhausted, false); assert.equal(truncated.lastStopReason, 'length');
    assert.deepEqual(truncated.toolErrors, [{ tool: 'read', message: 'EISDIR' }]);
    assert.equal(trials.find(t => t.id === 'recovered').status, 'passed');
    assert.equal(trials.find(t => t.id === 'recovered').lastStopReason, 'stop');
    assert.equal(trials.find(t => t.id === 'gateway').status, 'error');
    assert.equal(trials.find(t => t.id === 'gateway').outputBudgetExhausted, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('legacy console JSON is parsed without mistaking log lines for results', () => {
  const result = { model: 'muse', results: [{ phase: 'generation', tokens: 7 }] };
  assert.deepEqual(parseSpeedOutput(`Prefill log\nreport /tmp/report.html\n\n${JSON.stringify(result, null, 2)}\n`), result);
  assert.equal(parseSpeedOutput('not a completed result'), null);
});

test('clean turn caps retain verifier grades and real errors stay errors', () => {
  const root = mkdtempSync(join(tmpdir(), 'benchmark-boundary-'));
  try {
    const add = (id, reward, events) => {
      const dir = join(root, 'job', id); mkdirSync(join(dir, 'agent'), { recursive: true });
      writeFileSync(join(dir, 'result.json'), JSON.stringify({ trial_name: id, verifier_result: { rewards: { reward } } }));
      writeFileSync(join(dir, 'agent', 'pi.txt'), events.map(e => JSON.stringify(e)).join('\n'));
    };
    const cap = { type: 'benchmark_budget', maxTurns: 2, termination: 'abort' };
    const aborted = { type: 'message_end', message: { role: 'assistant', stopReason: 'error', errorMessage: 'This operation was aborted' } };
    add('cap-fail', 0, [
      { type: 'benchmark_request', reasoningEffort: 'none', maxTokens: 4096 },
      { type: 'message_end', message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'thinking', thinking: 'fixture thinking' }] } }, cap, aborted,
    ]);
    add('cap-pass', 1, [cap]);
    add('cap-error', null, [cap, { type: 'message_end', message: { role: 'assistant', stopReason: 'error', errorMessage: 'Connection error' } }]);
    add('old-abort', null, [{ type: 'benchmark_budget', maxTurns: 2 }, aborted]);
    add('quoted-marker', 1, [{ type: 'tool_execution_end', result: { content: [{ type: 'text', text: JSON.stringify(cap) }] } }]);
    const trials = taskResults(root), failed = trials.find(t => t.id === 'cap-fail');
    assert.equal(failed.status, 'failed'); assert.equal(failed.budgetExhausted, true);
    assert.equal(failed.thinkingObserved, true); assert.equal(failed.requestReasoningEffort, 'none');
    assert.equal(trials.find(t => t.id === 'cap-pass').status, 'passed');
    assert.equal(trials.find(t => t.id === 'cap-error').status, 'error');
    assert.equal(trials.find(t => t.id === 'old-abort').status, 'error');
    assert.equal(trials.find(t => t.id === 'quoted-marker').budgetExhausted, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('model discovery uses loaded LM Studio models and supports generic endpoints', async () => {
  let studio = true;
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/v0/models' && studio) res.end(JSON.stringify({ data: [
      { id: 'loaded', state: 'loaded', type: 'llm' },
      { id: 'qwen/qwen4-35b-a3b', state: 'loaded', type: 'vlm' },
      { id: 'cold', state: 'not-loaded', type: 'llm' },
      { id: 'cold-vlm', state: 'not-loaded', type: 'vlm' },
      { id: 'embed', state: 'loaded', type: 'embeddings' },
    ] }));
    else if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'muse' }] }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual((await discoverModels(endpoint)).models, [
      { id: 'loaded', loaded: true },
      { id: 'qwen/qwen4-35b-a3b', loaded: true },
    ]);
    studio = false;
    assert.equal((await discoverModels(endpoint)).models[0].id, 'muse');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('generated fixtures do not consume the inspector file budget', t => {
  const runs = mkdtempSync(join(tmpdir(), 'benchmark-inspector-'));
  const id = randomUUID();
  const root = join(runs, id);
  t.after(() => rmSync(runs, { recursive: true, force: true }));
  mkdirSync(join(root, 'fixtures'), { recursive: true });
  writeFileSync(join(root, 'run.json'), JSON.stringify({ id, status: 'completed' }));
  for (let i = 0; i < 800; i++) writeFileSync(join(root, 'fixtures', String(i)), '');
  mkdirSync(join(root, 'job', 'trial', 'fixtures'), { recursive: true });
  writeFileSync(join(root, 'job', 'trial', 'fixtures', 'result.txt'), 'ok');
  const manager = new RunManager({ runs });
  t.after(() => manager.close());
  assert.deepEqual(manager.detail(id).files, [
    { path: join('job', 'trial', 'fixtures', 'result.txt'), size: 2 },
  ]);
});

test('typed actions validate input before calling the runner', async () => {
  const actions = createActions({ start: () => assert.fail('invalid input reached runner') });
  await assert.rejects(() => actions.startRun.run({ kind: 'tasks', model: 'muse', repeats: -1 }));
});

test('first verified run prepares its runtime, reports setup errors and retries from the UI', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'benchmark-auto-setup-'));
  const server = createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'muse' }] })); else { res.statusCode = 404; res.end('{}'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let attempts = 0, child;
  const manager = new RunManager({ root: ROOT, runs: directory,
    setupRuntime: async (_, log) => { attempts++; log('Preparing runtime…'); if (attempts === 1) throw new Error('download interrupted'); },
    spawnProcess: () => { child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); return child; },
  });
  manager.health = async () => ({ docker: { ready: true }, taskReady: false });
  const config = { kind: 'tasks', model: 'muse', endpoint: `http://127.0.0.1:${server.address().port}`, tasks: ['money-split'] };
  try {
    await assert.rejects(() => manager.start(config), /download interrupted/);
    assert.equal(manager.setup.status, 'error'); assert.match(manager.setup.log, /download interrupted/);
    assert.equal(manager.list().length, 0);
    const run = await manager.start(config);
    assert.equal(attempts, 2); assert.equal(manager.setup.status, 'ready');
    const job = JSON.parse(manager.file(run.id, 'harbor.json').text);
    assert.equal(job.jobs_dir, join(directory, run.id));
    assert.ok(job.tasks[0].path.startsWith(ROOT));
    child.emit('close', 1);
    const fleet = await manager.start({ ...config, tasks: ['npm-version'], skillMode: 'guided' });
    const guided = JSON.parse(manager.file(fleet.id, 'harbor.json').text);
    assert.equal(guided.tasks[0].path, join(directory, fleet.id, 'fixtures', 'npm-version'));
    assert.equal(fleet.skillByTask['npm-version'], 'debug-runtime');
    assert.equal(fleet.suite, 'fleet-v1@1.0.0');
    assert.match(fleet.taskHashes['npm-version'], /^[0-9a-f]{64}$/);
    child.emit('close', 1);
  } finally { manager.close(); await new Promise(resolve => server.close(resolve)); rmSync(directory, { recursive: true, force: true }); }
});

test('runs persist, queued cancellation prevents execution, and restart marks interrupted work', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'benchmark-runner-'));
  const server = createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); if (req.url !== '/v1/models') { res.statusCode = 404; res.end('{}'); } else res.end(JSON.stringify({ data: [{ id: 'muse' }] })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const children = [];
  const spawnProcess = () => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); children.push(child); return child;
  };
  const manager = new RunManager({ root: ROOT, runs: directory, spawnProcess });
  const config = { kind: 'speed', model: 'muse', endpoint: `http://127.0.0.1:${server.address().port}` };
  try {
    const first = await manager.start(config), second = await manager.start(config);
    assert.equal(first.status, 'running'); assert.equal(second.status, 'queued'); assert.equal(children.length, 1);
    manager.cancel(second.id); children[0].stdout.emit('data', '\n' + JSON.stringify({ results: [] }, null, 2)); children[0].emit('close', 0);
    assert.equal(manager.get(first.id).status, 'completed'); assert.equal(manager.get(second.id).status, 'cancelled'); assert.equal(children.length, 1);
    const empty = await manager.start(config); children[1].emit('close', 0);
    assert.equal(manager.get(empty.id).status, 'error');
    const id = randomUUID(); mkdirSync(join(directory, id)); writeFileSync(join(directory, id, 'run.json'), JSON.stringify({ id, status: 'running', createdAt: new Date().toISOString() }));
    const restored = new RunManager({ root: ROOT, runs: directory, spawnProcess });
    assert.equal(restored.get(id).status, 'interrupted');
    assert.throws(() => manager.file(first.id, '../outside'));
    symlinkSync(join(ROOT, 'README.md'), join(directory, first.id, 'escape'));
    assert.throws(() => manager.file(first.id, 'escape'), /outside/);
  } finally { rmSync(directory, { recursive: true, force: true }); await new Promise(resolve => server.close(resolve)); }
});

test('localhost API rejects cross-origin requests, unknown actions and missing headers', async () => {
  const manager = { list: () => [], close() {} };
  const app = await startServer({ port: 0, manager, production: true });
  const endpoint = `http://127.0.0.1:${app.port}`;
  try {
    assert.equal((await fetch(endpoint + '/api/listRuns', { method: 'POST', body: '{}' })).status, 403);
    assert.equal((await fetch(endpoint + '/api/listRuns', { method: 'POST', headers: { 'X-Benchmark-Studio': '1', Origin: 'https://example.com' }, body: '{}' })).status, 403);
    assert.equal((await fetch(endpoint + '/api/nope', { method: 'POST', headers: { 'X-Benchmark-Studio': '1' }, body: '{}' })).status, 404);
    const response = await fetch(endpoint + '/api/listRuns', { method: 'POST', headers: { 'X-Benchmark-Studio': '1' }, body: '{}' });
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), []);
  } finally { await app.stop(); }
});

test('LM Studio v1 detection preserves the instance ID, loaded context and reasoning capabilities',async()=>{
  const server = createServer((req,res)=>res.end(JSON.stringify({models:[
    {key:'future/model',type:'llm',capabilities:{reasoning:{allowed_options:['low','high']}},
      loaded_instances:[{id:'custom-id',config:{context_length:24576,parallel:2}}]},
    {key:'cold',type:'llm',loaded_instances:[]}
  ]})));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const {models}=await discoverModels('http://127.0.0.1:'+server.address().port);
    assert.deepEqual(models,[{id:'custom-id',loaded:true,key:'future/model',context:24576,parallel:2,reasoning:['low','high']}]);
  }finally{await new Promise(resolve=>server.close(resolve))}
});
