import { exportJson } from '../lib/export.mjs';
import React, { useEffect, useEffectEvent, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { Hardware, Optimize, MachineComparison } from './optimize.jsx';
import { Comparison } from './comparison.jsx';
import { toggleComparison } from '../lib/comparison.mjs';
import { FunctionalChecks } from './checks.jsx';

async function action(name, input = {}) {
  const response = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Benchmark-Studio': '1' }, body: JSON.stringify(input) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const number = value => value == null ? '—' : Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value);
const percent = value => value == null ? '—' : `${Math.round(value * 100)}%`;
const duration = value => value == null ? '—' : value < 60 ? `${number(value)}s` : `${number(value / 60)}m`;
const busy = status => ['queued', 'running', 'cancelling'].includes(status);
const date = value => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5"/>,
    play: <path d="m8 5 11 7-11 7Z"/>,
    terminal: <><path d="m4 6 6 6-6 6m9 0h7"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.grid}</svg>;
}
function Badge({ status }) { return <span className={`badge ${status}`}><span/>{status.replaceAll('_', ' ')}</span>; }
function Metric({ label, value, note }) { return <div className="metric"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>; }
function Field({ label, children, note }) { return <label className="field"><span>{label}</span>{children}{note && <small>{note}</small>}</label>; }

function keyed(items) {
  const occurrences = new Map();
  return items.map(item => {
    const id = JSON.stringify(item);
    const count = occurrences.get(id) || 0;
    occurrences.set(id, count + 1);
    return { item, key: id + ':' + count };
  });
}

function App() {
  const [page, setPage] = useState('new');
  const [host,setHost]=useState(null), [job,setJob]=useState({saved:[]});
  const [imported,setImported]=useState([]);
  async function updateJob(){
    const next=await action('calibration');
    setJob(prev=>next.busy ? {...next,saved:prev.saved} : next);
  }
  async function detect(){
    try {
      const info=await action('machine'); setHost(info);
      const url=info.port ? 'http://localhost:'+info.port : endpoint;
      setEndpoint(url);
      await connect(url,true);
    } catch(e){setError(e.message)}
  }
  const pollJob = useEffectEvent(() => updateJob().catch(e => setError(e.message)));
  useEffect(()=>{
    if (!job.busy) return;
    const timer=setInterval(() => pollJob(), 2000);
    return ()=>clearInterval(timer);
  },[job.busy]);
  const [kind, setKind] = useState('tasks');
  const [endpoint, setEndpoint] = useState('http://localhost:11434');
  const lmEndpoint='http://localhost:'+(host?.port || 1234);
  const [models, setModels] = useState([]), [model, setModel] = useState('');
  const [suite, setSuite] = useState(null), [tasks, setTasks] = useState(['money-split', 'csv-parser', 'ticket-triage']);
  const [skillMode, setSkillMode] = useState('');
  const visibleTasks = suite?.tasks.filter(task => Boolean(task.skill) === Boolean(skillMode)) || [];
  const [health, setHealth] = useState(null), [runs, setRuns] = useState([]);
  const [selected, setSelected] = useState(null), [detail, setDetail] = useState(null);
  const [error, setError] = useState(''), [pending, setPending] = useState(false), [connecting, setConnecting] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [options, setOptions] = useState({ repeats: 1, maxTurns: 24, maxTokens: 4096, contextWindow: 16384, timeout: 600, reasoning: 'default', temperature: 0, genTokens: 256 });
  const [phases, setPhases] = useState(['prefill', 'generation']);
  const [sizes, setSizes] = useState('256,2048,8192'), [depths, setDepths] = useState('0'), [concurrency, setConcurrency] = useState('1,2,4');
  const [file, setFile] = useState(null), [tab, setTab] = useState('activity');
  const [compare, setCompare] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const activeRuns = runs.filter(run => busy(run.status));
  const opt = (key, value) => setOptions(prev => ({ ...prev, [key]: value }));
  const toggle = (list, item) => list.includes(item) ? list.filter(x => x !== item) : [...list, item];

  async function connect(value = endpoint, automatic = false) {
    setConnecting(true); setError('');
    try {
      const found = await action('discoverModels', { endpoint: value }); setModels(found.models);
      setModel(previous => found.models.some(m => m.id === previous) ? previous : found.models[0]?.id || '');
      if (!found.models.length && !automatic) setError('No models loaded. Start your local server or open Optimize.');
    } catch (e) { setModels([]); setModel(''); if(!automatic) setError(e.message); }
    finally { setConnecting(false); }
  }
  const { selectedModel, loaded, calibrated } = modelDetails(models, model, host, endpoint, job);
  useEffect(()=>{
    opt('contextWindow',Math.min(loaded?.context || 16384,262144));
  },[loaded?.context,model]);
  useEffect(()=>{
    if (selectedModel?.reasoning?.includes('low')) opt('reasoning','low');
    else opt('reasoning','default');
  },[model, selectedModel?.reasoning]);
  async function refresh() { setRuns(await action('listRuns')); }
  const initialize = useEffectEvent(() => {
    const fail = e => setError(e.message);
    void action('suite').then(setSuite, fail);
    void action('health').then(setHealth, fail);
    void detect();
    void updateJob().catch(fail);
  });
  useEffect(() => { initialize(); }, []);

  const loadRuns = useEffectEvent(async (id, signal) => {
    try {
      const [all, run] = await Promise.all([
        action('listRuns'),
        id ? action('getRun', { id }) : null,
      ]);
      if (signal.aborted) return;
      setRuns(all);
      if (run) {
        setDetail(run);
        setElapsed(run.startedAt ? (Date.now() - Date.parse(run.startedAt)) / 1000 : 0);
      }
    } catch (e) {
      if (!signal.aborted) setError(e.message);
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function poll() {
      await loadRuns(selected, controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, 1500);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [selected]);

  async function launch(config) {
    setPending(true); setError('');
    const poll = setInterval(() => action('health').then(setHealth).catch(() => {}), 2000);
    try {
      const run = await action('startRun', config); setSelected(run.id); setPage('run'); setDetail(run); setFile(null); setTab('activity'); await refresh();
    } catch (e) { setError(e.message); }
    finally { clearInterval(poll); setPending(false); action('health').then(setHealth).catch(() => {}); }
  }
  async function start(event) {
    event.preventDefault();
    const csv = value => value.split(',').map(v => Number(v.trim()));
    await launch({ kind, endpoint, model, ...(kind === 'tasks' ? { tasks, skillMode: skillMode || undefined } : {}), phases, ...options, sizes: csv(sizes), depths: csv(depths), concurrency: csv(concurrency) });
  }
  async function openRun(id) { setSelected(id); setDetail(null); setFile(null); setPage('run'); setTab('activity'); }
  async function openFile(path) { try { setFile(await action('getFile', { id: selected, path })); } catch (e) { setError(e.message); } }
  async function cancel() { try { await action('cancelRun', { id: selected }); await refresh(); } catch (e) { setError(e.message); } }
  function download() {
    const blob = new Blob([exportJson(detail)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `benchmark-${detail.id}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const goNew = () => { setPage('new'); setSelected(null); setFile(null); };
  const pairedMode = detail?.config.skillMode === 'guided' ? 'baseline' : 'guided';
  const comparedIds = new Set(compare);
  const compared = runs.filter(run => comparedIds.has(run.id));

  return <div className="app-shell">
    <Sidebar goNew={goNew} page={page} setPage={setPage} setSelected={setSelected} setError={setError} runs={runs} selected={selected} openRun={openRun}/>

    <main>
      <Topbar page={page}/>
      <div className="content">
        {error && <div className="error-banner" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><Icon name="close"/></button></div>}
        <Introduction page={page} host={host} detect={detect}/>

        {page==='optimize' && <Optimize action={action} host={host} job={job} update={updateJob} active={activeRuns.length>0} setError={setError}/>}
        {page === 'new' && <>
          <details className="launch-help"><summary>Run from any terminal</summary><p>CLI only</p><code>npx -y the-benchmark</code><code>bunx the-benchmark</code><p>Open this UI</p><code>npx -y the-benchmark studio</code><code>bunx the-benchmark studio</code><small>Optional UI dependencies install automatically on first launch. Docker is needed only for verified tasks.</small></details>
          <div className="mode-tabs" role="tablist" aria-label="Benchmark type"><button role="tab" aria-selected={kind === 'tasks'} className={kind === 'tasks' ? 'active' : ''} onClick={() => setKind('tasks')}><Icon name="terminal"/>Verified agent tasks<span>NEW</span></button><button role="tab" aria-selected={kind === 'speed'} className={kind === 'speed' ? 'active' : ''} onClick={() => setKind('speed')}><Icon name="clock"/>Serving performance</button></div>
          <form onSubmit={start}>
            <LoadedModel loaded={loaded} calibrated={calibrated} opt={opt}/>

            <div className="setup-grid">
              <ConnectionPanel endpoint={endpoint} setEndpoint={setEndpoint} connect={connect} lmEndpoint={lmEndpoint} setModels={setModels} setModel={setModel} connecting={connecting} model={model} models={models} kind={kind}/>

              <TaskPanel kind={kind} skillMode={skillMode} suite={suite} setTasks={setTasks} setSkillMode={setSkillMode} visibleTasks={visibleTasks} tasks={tasks} toggle={toggle} phases={phases} setPhases={setPhases}/>

            </div>
            <SettingsPanel setAdvanced={setAdvanced} advanced={advanced} kind={kind} options={options} opt={opt} phases={phases} sizes={sizes} setSizes={setSizes} depths={depths} setDepths={setDepths} concurrency={concurrency} setConcurrency={setConcurrency}/>

            <LaunchRow kind={kind} tasks={tasks} options={options} phases={phases} activeRuns={activeRuns} job={job} pending={pending} model={model} connecting={connecting} health={health}/>
          </form>
          <Environment kind={kind} health={health} setHealth={setHealth} setError={setError}/>

        </>}

        <RunView page={page} detail={detail} elapsed={elapsed} cancel={cancel} launch={launch} pending={pending} pairedMode={pairedMode} download={download} suite={suite} setFile={setFile} tab={tab} setTab={setTab} openFile={openFile}/>

        {['history', 'compare'].includes(page) && <>
          <History page={page} goNew={goNew} compare={compare} setPage={setPage} job={job} imported={imported} setImported={setImported} setError={setError} compared={compared} suite={suite} openRun={openRun} setCompare={setCompare} runs={runs}/>

        </>}
        <footer><span>the-benchmark</span><a href="/privacy/">Privacy</a><span>Local models. Observable work.</span><span className="mono">Local Studio</span></footer>
      </div>
    </main>
    {file && <div className="modal-backdrop" onClick={() => setFile(null)}><dialog open className="file-modal" aria-label="File inspector" onClick={e => e.stopPropagation()}><div className="panel-heading"><h2>{file.path}</h2><button className="text-button" onClick={() => setFile(null)} aria-label="Close file inspector"><Icon name="close"/></button></div><pre>{file.text}</pre></dialog></div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);

function History({ page, goNew, compare, setPage, job, imported, setImported, setError, compared, suite, openRun, setCompare, runs }) {
  const selection = new Set(compare);
  return <>
          <div className="page-heading"><div><div className="eyebrow">YOUR EXPERIMENTS</div><h1>{page === 'compare' ? 'Compare' : 'Run history'}</h1><p>{page === 'compare' ? 'Compare hardware calibrations and verified task outcomes.' : 'Saved locally. Compare runs across models or skill modes.'}</p></div><button className="primary compact" onClick={goNew}>New benchmark<Icon name="arrow"/></button></div>
          {page === 'history' && compare.length > 0 && <div className="compare-toolbar"><span>{compare.length} run{compare.length === 1 ? '' : 's'} selected · one per model and skill mode</span><button className="primary compact" onClick={() => setPage('compare')}>Compare<Icon name="arrow"/></button></div>}
          {page === 'compare' && <><MachineComparison reports={job.saved} imported={imported} setImported={setImported} setError={setError}/><Comparison runs={compared} suite={suite} inspect={openRun}/><div className="compare-toolbar"><h2>Choose saved runs</h2><button className="text-button" onClick={() => setCompare([])}>Clear selection</button></div></>}

          <section className="panel result-panel"><div className="table-scroll"><table><thead><tr><th><span className="sr-only">Compare</span></th><th>Model</th><th>Benchmark</th><th>Status</th><th>Success</th><th>Started</th><th/></tr></thead><tbody>{runs.filter(run => page !== 'compare' || run.config.kind === 'tasks').map(run => <tr key={run.id}><td><input type="checkbox" aria-label={`Compare ${run.config.model}, run ${run.id}`} disabled={run.config.kind !== 'tasks' || busy(run.status)} checked={selection.has(run.id)} onChange={() => setCompare(previous => toggleComparison(previous, run, runs))}/></td><td><strong>{run.config.model}</strong><small>{run.id.slice(0, 8)}</small></td><td>{run.config.kind === 'tasks' ? run.config.skillMode ? 'Engineering Tasks · ' + run.config.skillMode : 'Verified tasks' : 'Serving performance'}</td><td><Badge status={run.status}/></td><td>{percent(run.summary?.successRate)}{run.summary && <small>{run.summary.passed + run.summary.failed}/{run.summary.expected} graded</small>}</td><td>{date(run.createdAt)}</td><td><button className="text-button" onClick={() => openRun(run.id)} aria-label={`Inspect run ${run.id}`}><Icon name="arrow"/></button></td></tr>)}{!runs.length && <tr><td colSpan="7" className="empty-cell">Your first benchmark starts here.<button className="text-button" onClick={goNew}>Create a run →</button></td></tr>}</tbody></table></div></section>
  </>;
}

function Inspector({ tab, setTab, detail, openFile }) {
  return <>
          <section className="panel inspector"><div className="inspector-tabs"><button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>Live activity</button><button className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>Artifacts & logs <span>{detail.files?.length || 0}</span></button><button className={tab === 'config' ? 'active' : ''} onClick={() => setTab('config')}>Configuration</button>{busy(detail.status) && <span className="live-label"><span className="dot"/>LIVE</span>}</div>
            {tab === 'activity' && <><div className="terminal"><div className="terminal-bar"><span/><span/><span/><small>local runner</small></div><pre>{detail.console || (detail.status === 'queued' ? 'Waiting for the current benchmark to finish…' : 'Starting the local runner…')}</pre></div>{detail.events?.length > 0 && <div className="events"><h3>Agent transcript</h3>{keyed(detail.events.filter(e => ['tool_execution_start', 'tool_execution_end', 'message_end', 'benchmark_budget'].includes(e.type)).slice(-30)).map(({item: event, key}) => <details key={key}><summary><span className="mono">{event.trial}</span> {event.toolName || event.message?.role || event.type}</summary><pre>{JSON.stringify(event.message || event.result || event.args || event, null, 2)}</pre></details>)}</div>}</>}
            {tab === 'files' && <div className="file-list">{detail.files?.map(f => <button key={f.path} onClick={() => openFile(f.path)}><span className="mono">{f.path}</span><span>{number(f.size / 1024)} KB <Icon name="arrow" size={14}/></span></button>)}{!detail.files?.length && <p>No files saved yet.</p>}</div>}
            {tab === 'config' && <pre className="config-code">{JSON.stringify({ ...detail.config, versions: detail.versions, suite: detail.suite, taskHashes: detail.taskHashes, backend: detail.backend, hardware: detail.hardware }, null, 2)}</pre>}
          </section>
  </>;
}

function SpeedResults({ detail, setFile }) {
  return <>
          {detail.speed && <section className="panel result-panel"><div className="panel-heading"><h2>Measurement results</h2></div><div className="table-scroll"><table><thead><tr><th>Phase</th><th>Configuration</th><th>Result</th></tr></thead><tbody>{keyed(detail.speed.results).map(({item: row, key}, i) => <tr key={key}><td>{row.phase}</td><td className="mono">{Object.entries(row).filter(([key, value]) => key !== 'phase' && !Array.isArray(value) && typeof value !== 'object').slice(0, 3).map(([key, value]) => `${key}: ${value}`).join(' · ')}</td><td><button className="text-button" onClick={() => setFile({ path: `${row.phase} / sample ${i + 1}`, text: JSON.stringify(row, null, 2) })}>Inspect sample →</button></td></tr>)}</tbody></table></div></section>}
  </>;
}

function TrialResults({ detail, suite }) {
  return <>
          {detail.config.kind === 'tasks' && <section className="panel result-panel"><div className="panel-heading"><h2>Task outcomes</h2><span className="small-label">INDEPENDENT VERIFICATION</span></div><div className="table-scroll"><table><thead><tr><th>Task / attempt</th><th>Outcome</th><th>Agent time</th><th>Input tokens</th><th>Output tokens</th></tr></thead><tbody>{detail.trials?.map(trial => <tr key={trial.id}><td><strong>{suite?.tasks.find(t => t.id === trial.task)?.title || trial.task}</strong><small>{trial.id}{trial.budgetExhausted ? ' · turn budget reached' : ''}{trial.outputBudgetExhausted ? ' · output token limit reached' : ''}</small>{detail.config.reasoning === 'none' && trial.thinkingObserved && <small>Thinking was observed despite the off request.</small>}{trial.lastStopReason === 'length' && <small className="error-text">The final model response was truncated. Increase output tokens per turn and allow enough task time for a new attempt.</small>}{keyed(trial.toolErrors || []).map(({item: error, key}) => <small className="error-text" key={key}>{error.tool}: {error.message}</small>)}{trial.error && <small className="error-text">{trial.error.type}: {trial.error.message}</small>}</td><td><Badge status={trial.status}/></td><td>{duration(trial.seconds)}</td><td>{number(trial.inputTokens)}</td><td>{number(trial.outputTokens)}</td></tr>)}{!detail.trials?.length && <tr><td colSpan="5" className="empty-cell">{busy(detail.status) ? 'Preparing the environment. Task outcomes appear as attempts finish.' : 'No graded attempts.'}</td></tr>}</tbody></table></div></section>}
  </>;
}

function RunSummary({ detail, elapsed, cancel, launch, pending, pairedMode, download }) {
  return <>
          <div className="page-heading"><div><div className="eyebrow">{detail.config.kind === 'tasks' ? 'VERIFIED AGENT TASKS' : 'SERVING PERFORMANCE'}</div><h1 className="run-title">{detail.config.model}</h1><p>{date(detail.createdAt)} <span className="slash">/</span> {detail.config.kind === 'tasks' ? `Pi ${detail.versions.pi} · ${detail.config.skillMode ? 'Engineering Tasks · ' + detail.config.skillMode : 'Local foundations'}` : detail.config.phases.join(' + ')}</p></div><Badge status={detail.status}/></div>
          <RunMetrics detail={detail} elapsed={elapsed}/>
          <div className="run-actions">{busy(detail.status) ? <button className="secondary" onClick={cancel} disabled={detail.status === 'cancelling'}>{detail.status === 'cancelling' ? 'Cleaning up…' : 'Cancel run'}</button> : <button className="primary compact" onClick={() => launch(detail.config)} disabled={pending}><Icon name="refresh"/>Run again</button>}
            {detail.config.skillMode && !busy(detail.status) && <button className="secondary" disabled={pending} onClick={() => launch({ ...detail.config, skillMode: pairedMode })}>Run {pairedMode}</button>}
            <button className="secondary" onClick={download}>Export JSON</button><span className="mono run-id">{detail.id.slice(0, 8)}</span></div>
  </>;
}

function Environment({ kind, health, setHealth, setError }) {
  return <>
          <div className="environment-strip"><span className="small-label">YOUR ENVIRONMENT</span>{kind === 'tasks' && ['docker', 'harbor', 'image'].map(key => <span className="env-check" key={key}><span className={`dot ${health?.[key]?.ready ? '' : 'muted'}`}/>{key === 'image' ? 'Pi image' : key === 'harbor' ? 'Harbor' : 'Docker'} {!health ? 'checking…' : health[key]?.ready ? 'ready' : 'unavailable'}</span>)}<button className="text-button" onClick={() => action('health').then(setHealth).catch(e => setError(e.message))}>Refresh</button></div>
          {kind === 'tasks' && health && !health.taskReady && <p className="setup-note">{health.docker.ready ? 'The task runner will be downloaded and prepared when you run your first benchmark. Initial setup requires internet access and may take several minutes.' : 'Start Docker Desktop (or the Docker daemon), then refresh.'}</p>}
          {health?.setup?.log && <details className="setup-note" open={health.setup.status === 'running'}><summary>Task runner setup · {health.setup.status}</summary><pre>{health.setup.log}</pre></details>}
  </>;
}

function LaunchRow({ kind, tasks, options, phases, activeRuns, job, pending, model, connecting, health }) {
  return <>
            <div className="launch-row"><div><strong>{kind === 'tasks' ? `${tasks.length} tasks × ${options.repeats} attempt${options.repeats === 1 ? '' : 's'}` : `${phases.length} phases · ${options.repeats} repeats`}</strong><small>{activeRuns.length ? 'Queued after the current run. One local model at a time.' : 'Results and transcripts are saved locally.'}</small></div><button type="submit" className="primary" disabled={job.busy || pending || !model || connecting || (kind === 'tasks' ? !tasks.length || !health?.docker?.ready : !phases.length)}><Icon name="play" size={16}/>{pending ? (health?.setup?.status === 'running' ? 'Preparing task runner…' : 'Starting…') : activeRuns.length ? 'Queue benchmark' : 'Run benchmark'}<Icon name="arrow"/></button></div>
  </>;
}

function SettingsPanel({ setAdvanced, advanced, kind, options, opt, phases, sizes, setSizes, depths, setDepths, concurrency, setConcurrency }) {
  return <>
            <section className="panel settings-panel"><div className="panel-heading"><span className="step">03</span><h2>Set the budget</h2><button type="button" className="text-button" onClick={() => setAdvanced(!advanced)}>{advanced ? 'Less' : 'Advanced'} {advanced ? '−' : '+'}</button></div>
              <div className="field-grid"><Field label={kind === 'tasks' ? 'Attempts per task' : 'Repeats'}><input type="number" min="1" max="10" value={options.repeats} onChange={e => opt('repeats', +e.target.value)}/></Field><Field label="Reasoning"><select value={options.reasoning} onChange={e => opt('reasoning', e.target.value)}>{['none', 'default', 'low', 'medium', 'high'].map(v => <option key={v} value={v}>{v === 'default' ? 'Server default' : v === 'none' ? 'Off (requested)' : v[0].toUpperCase() + v.slice(1)}</option>)}</select></Field><Field label={kind === 'tasks' ? 'Time limit / task' : 'Tool/decision request limit'}><div className="unit-input"><input type="number" min="30" max="3600" value={options.timeout} onChange={e => opt('timeout', +e.target.value)}/><span>seconds</span></div></Field>{(kind === 'tasks' || phases.includes('agentic')) && <Field label="Maximum turns"><input type="number" min="1" max="100" value={options.maxTurns} onChange={e => opt('maxTurns', +e.target.value)}/></Field>}</div>
              {advanced && <div className="field-grid advanced">{(kind === 'tasks' || phases.includes('agentic')) && <Field label="Output tokens / turn"><input type="number" min="256" max="32768" value={options.maxTokens} onChange={e => opt('maxTokens', +e.target.value)}/></Field>}{kind === 'tasks' && <><Field label="Context window" note="Match the context configured in your server."><input type="number" min="4096" max="262144" value={options.contextWindow} onChange={e => opt('contextWindow', +e.target.value)}/></Field><Field label="Temperature"><input type="number" min="0" max="2" step="0.1" value={options.temperature} onChange={e => opt('temperature', +e.target.value)}/></Field></>}{kind === 'speed' && <><Field label="Prompt sizes"><input value={sizes} onChange={e => setSizes(e.target.value)}/></Field><Field label="Context depths"><input value={depths} onChange={e => setDepths(e.target.value)}/></Field><Field label="Concurrency levels"><input value={concurrency} onChange={e => setConcurrency(e.target.value)}/></Field><Field label="Generation tokens"><input type="number" min="32" max="4096" value={options.genTokens} onChange={e => opt('genTokens', +e.target.value)}/></Field></>}</div>}
            </section>
  </>;
}

function TaskPanel({ kind, skillMode, suite, setTasks, setSkillMode, visibleTasks, tasks, toggle, phases, setPhases }) {
  const selection = new Set(tasks);
  return <>
              <section className="panel tasks-panel"><div className="panel-heading"><span className="step">02</span><h2>{kind === 'tasks' ? 'Choose the work' : 'Choose measurements'}</h2><span className="small-label">{kind === 'tasks' ? skillMode ? 'ENGINEERING TASKS' : 'LOCAL FOUNDATIONS' : 'EXISTING BENCHMARKS'}</span></div>
                <p className="section-description">{kind === 'tasks' ? 'Choose a suite and select tasks for independent verification.' : 'The original benchmark modes, now accessible from Studio.'}</p>
                {kind === 'tasks' && suite && <>
                  <Field label="Task suite"><select value={skillMode} onChange={e => {
                    const next = e.target.value;
                    if (Boolean(next) !== Boolean(skillMode)) setTasks(suite.tasks.filter(t => Boolean(t.skill) === Boolean(next)).map(t => t.id));
                    setSkillMode(next);
                  }}>
                    <option value="">Local foundations</option>
                    <option value="baseline">Engineering Tasks · baseline</option>
                    <option value="guided">Engineering Tasks · guided by skills</option>
                  </select></Field>
                  {skillMode && <Field label="Select a skill group"><select value="" onChange={e => setTasks(visibleTasks.filter(t => e.target.value === '*' || t.skill === e.target.value).map(t => t.id))}>
                    <option value="" disabled>{tasks.length} selected · choose a group</option>
                    <option value="*">All engineering tasks</option>
                    {[...new Set(visibleTasks.map(t => t.skill))].map(skill => <option key={skill} value={skill}>{skill}</option>)}
                  </select></Field>}
                </>}
                {kind === 'tasks' ? visibleTasks.map((task, i) => <label className={`task-card ${selection.has(task.id) ? 'checked' : ''}`} key={task.id}><input type="checkbox" checked={selection.has(task.id)} onChange={() => setTasks(toggle(tasks, task.id))}/><span className="task-number">{String(i+1).padStart(2,'0')}</span><span className="task-copy"><strong>{task.title}</strong><small>{task.skill ? task.category + ' · ' + task.skill : task.description}</small></span>{!task.skill && <span className="category">{task.category}</span>}</label>) : [
                  ['prefill', 'Prompt processing', 'Measure how quickly the model reads different context sizes.'],
                  ['generation', 'Token generation', 'Measure decode speed, including deeper context.'],
                  ['concurrent', 'Concurrency sweep', 'Measure serving capacity with parallel requests.'],
                  ['agentic', 'Legacy agent smoke test', 'The original tip calculator tool loop; completion is self-reported.'],
                  ['system-one', 'Typed decisions', 'The existing support triage test, using the local provider only.'],
                ].map(([id, title, description], i) => <label className={`task-card ${phases.includes(id) ? 'checked' : ''}`} key={id}><input type="checkbox" checked={phases.includes(id)} onChange={() => setPhases(toggle(phases, id))}/><span className="task-number">{String(i+1).padStart(2,'0')}</span><span className="task-copy"><strong>{title}</strong><small>{description}</small></span></label>)}
                <div className="suite-footnote"><Icon name="check" size={14}/>{kind === 'tasks' ? 'Fresh Docker workspace · separate verifier · no LLM judge' : 'Same CLI and reports · no Docker required'}</div>
              </section>
  </>;
}

function ConnectionPanel({ endpoint, setEndpoint, connect, lmEndpoint, setModels, setModel, connecting, model, models, kind }) {
  return <>
              <section className="panel connection-panel"><div className="panel-heading"><span className="step">01</span><h2>Choose your model</h2><span className="small-label">LOCAL SERVER</span></div>
                <div className="provider-buttons"><button type="button" className={endpoint === 'http://localhost:11434' ? 'chosen' : ''} onClick={() => { setEndpoint('http://localhost:11434'); void connect('http://localhost:11434'); }}>Ollama</button><button type="button" className={endpoint === lmEndpoint ? 'chosen' : ''} onClick={() => { setEndpoint(lmEndpoint); void connect(lmEndpoint); }}>LM Studio</button></div>
                <Field label="Endpoint"><div className="input-action"><input aria-label="Endpoint" value={endpoint} onChange={e => { setEndpoint(e.target.value); setModels([]); setModel(''); }} placeholder="http://localhost:11434" required/><button type="button" onClick={() => connect()} disabled={connecting} aria-label="Refresh models"><Icon name="refresh"/></button></div></Field>
                <Field label="Model"><select value={model} onChange={e => setModel(e.target.value)} required><option value="">{connecting ? 'Connecting…' : 'Select a local model'}</option>{models.map(m => <option value={m.id} key={m.id}>{m.id}</option>)}</select></Field>
                <div className={`connection-status ${models.length ? 'ready' : ''}`}><span className="dot"/>{connecting ? 'Checking local endpoint…' : models.length ? `${models.length} model${models.length > 1 ? 's' : ''} available` : 'Waiting for a local model'}</div>
                {kind === 'tasks' && <div className="harness-note"><span className="small-label">AGENT HARNESS</span><strong>Pi <span className="mono">1.0.4</span></strong><p>A fixed harness and fresh sessions keep model comparisons consistent.</p></div>}
              </section>
  </>;
}

function LoadedModel({ loaded, calibrated, opt }) {
  return <>
            {loaded && <p className="setup-note">Loaded context · {number(loaded.context)} tokens · {loaded.parallel} parallel</p>}
            {calibrated && <p className="setup-note">Passing calibration for this context · {calibrated.best.reasoning} reasoning · {(calibrated.best.elapsedMs/1000).toFixed(2)} s
              <button className="text-button" type="button" onClick={()=>opt('reasoning',calibrated.best.reasoning)}>Use reasoning setting</button></p>}
  </>;
}

function Topbar({ page }) {
  return <>
      <header className="topbar"><span>Workspace <span className="slash">/</span> {page === 'optimize' ? 'Optimize' : page === 'new' ? 'Benchmark' : page === 'history' ? 'Run history' : page === 'compare' ? 'Compare' : 'Run inspector'}</span><span className="top-local"><span className="dot"/>LOCAL INFERENCE</span></header>
  </>;
}

function Sidebar({ goNew, page, setPage, setSelected, setError, runs, selected, openRun }) {
  return <>
    <aside className="sidebar">
      <button className="brand" onClick={goNew}><span className="brand-mark">b<span>.</span></span><span>the-benchmark<small>LOCAL EVALUATION LAB</small></span></button>
      <div className="workspace-tag"><span className="dot"/>Personal workspace<span className="mono">LOCAL</span></div>
      <nav aria-label="Main navigation">
        <button className={page === 'new' ? 'nav active' : 'nav'} onClick={goNew}><Icon name="grid"/>Benchmark<span>01</span></button>
        <button className={page === 'optimize' ? 'nav active' : 'nav'} onClick={() => { setPage('optimize'); setSelected(null); setError(''); }}><Icon name="terminal"/>Optimize<span>02</span></button>
        <button className={page === 'compare' ? 'nav active' : 'nav'} onClick={() => { setPage('compare'); setSelected(null); }}><Icon name="grid"/>Compare<span>03</span></button>
        <button className={page === 'history' ? 'nav active' : 'nav'} onClick={() => { setPage('history'); setSelected(null); }}><Icon name="clock"/>Run history<span>{runs.length}</span></button>
      </nav>
      <div className="sidebar-label">RECENT RUNS</div>
      <div className="recent-runs">{runs.slice(0, 7).map(run => <button className={`recent ${selected === run.id ? 'selected' : ''}`} key={run.id} onClick={() => openRun(run.id)}><span className={`run-dot ${run.status}`}/><span>{run.config.model}<small>{run.config.kind === 'tasks' ? run.config.skillMode ? 'Engineering Tasks · ' + run.config.skillMode : 'Verified tasks' : 'Serving performance'} · {date(run.createdAt)}</small></span></button>)}{!runs.length && <p className="sidebar-empty">Your experiments will appear here.</p>}</div>
      <div className="sidebar-bottom"><span className="dot"/>Runs stay on this machine<small>Benchmark · Optimize · Compare</small></div>
    </aside>
  </>;
}

function modelDetails(models, model, host, endpoint, job) {
  const selectedModel=models.find(m=>m.id===model);
  const loaded=selectedModel?.context ? selectedModel : host?.loaded.find(m=>m.id===model && endpoint==='http://localhost:'+host.port);
  const calibrated=job.saved.filter(r=>r.live && r.hardware.gpu===host?.hardware.gpu && r.hardware.cpu===host?.hardware.cpu)
    .flatMap(r=>r.results).find(r=>r.model.key===loaded?.key && r.best?.context===loaded?.context);
  return { selectedModel, loaded, calibrated };
}

function RunMetrics({ detail, elapsed }) {
  const { passed = 0, failed = 0, expected = 0, setupErrors = 0, errors = 0, inputTokens, outputTokens } = detail.summary || {};
  const totalTokens = inputTokens == null && outputTokens == null ? null : (inputTokens || 0) + (outputTokens || 0);
  const seconds = busy(detail.status) ? elapsed : detail.seconds;
  return (
          <div className="metrics">{detail.config.kind === 'tasks' ? <><Metric label="Passed / planned" value={percent(detail.summary?.successRate)} note={`${passed} passed · ${(passed) + (failed)}/${expected} graded`}/><Metric label="Median task time" value={duration(detail.summary?.medianSeconds)} note="Agent execution, excluding setup"/><Metric label="Tokens used" value={number(totalTokens)} note={`${number(detail.summary?.outputTokens)} output tokens`}/><Metric label="Elapsed" value={duration(seconds)} note={`${setupErrors} setup errors · ${errors} execution errors`}/></> : <><Metric label="Run time" value={duration(seconds)}/><Metric label="Phases" value={detail.config.phases.length}/><Metric label="Repeats" value={detail.config.repeats}/><Metric label="Backend" value={new URL(detail.config.endpoint).port}/></>}</div>
  );
}

function RunView({ page, detail, elapsed, cancel, launch, pending, pairedMode, download, suite, setFile, tab, setTab, openFile }) {
  return <>
        {page === 'run' && detail && <>
          <RunSummary detail={detail} elapsed={elapsed} cancel={cancel} launch={launch} pending={pending} pairedMode={pairedMode} download={download}/>

          {detail.error && <div className="error-banner" role="alert">{detail.error}</div>}
          {detail.config.kind === 'tasks' && <FunctionalChecks run={detail} suite={suite}/>}
          <TrialResults detail={detail} suite={suite}/>
          <SpeedResults detail={detail} setFile={setFile}/>
          <Inspector tab={tab} setTab={setTab} detail={detail} openFile={openFile}/>

          <p className="results-note">{detail.config.kind === 'tasks' ? 'Success requires passing every functional check. Setup and execution errors are reported separately; success includes only independently graded attempts. These tasks are too narrow for general capability claims.' : 'Legacy agent completion is self-reported. Use verified agent tasks to measure correctness.'}</p>
        </>}
        {page === 'run' && !detail && <p className="loading">Loading run…</p>}
  </>;
}

function Introduction({ page, host, detect }) {
  return <>
        {['new','optimize'].includes(page) && <>
          <div className="hero"><div className="eyebrow"><span/>LOCAL MODEL LAB</div><h1>{page==='new'?'Benchmark':'Optimize'}<span>.</span></h1>
          <p>{page==='new'?'Measure response speed or verify work against independent checks.':'Test context length and GPU placement on this machine.'}</p></div>
          <Hardware host={host} refresh={detect}/>
        </>}
  </>;
}
