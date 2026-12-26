import { exportJson } from '../lib/export.mjs';
import React, { useState } from 'react';
import { configurations, loadCommand, reportRows } from '../lib/profile.mjs';

const memory = (n) => (n ? (n / 2 ** 30).toFixed(1) + ' GiB' : 'Unknown');
const seconds = (n) => (Number.isFinite(n) ? (n / 1000).toFixed(2) + ' s' : '—');
export function Hardware({ host, refresh }) {
  const h = host?.hardware;
  return (
    <section className="machine">
      <div>
        <strong>{h?.gpu || h?.cpu || 'Detecting hardware…'}</strong>
        <small>
          {h &&
            [
              h.platform,
              h.unified ? memory(h.hostMemoryBytes) + ' unified' : memory(h.gpuBytes) + ' VRAM',
              !h.unified && memory(h.hostMemoryBytes) + ' host RAM',
              h.platform === 'WSL2' && memory(h.memoryBytes) + ' WSL',
            ]
              .filter(Boolean)
              .join(' · ')}
        </small>
      </div>
      <div>
        <strong>
          {host?.available
            ? host.models.length + ' local models'
            : host
              ? 'LM Studio CLI unavailable'
              : 'Checking LM Studio…'}
        </strong>
        <small>
          {host?.port
            ? 'Local server · ' + host.port + ' · ' + host.loaded.length + ' loaded'
            : 'Start the LM Studio server to measure'}
        </small>
      </div>
      <button className="secondary" onClick={refresh}>
        Refresh
      </button>
    </section>
  );
}

export function Optimize({ action, host, job, update, active, setError }) {
  const [key, setKey] = useState('');
  const [contexts, setContexts] = useState([16384, 32768]);
  const [effort, setEffort] = useState('auto');
  const [pending, setPending] = useState(false);
  const busy = job.busy || pending;
  const disabled = busy || active || !host?.models.length || !contexts.length;
  async function run(live) {
    setError('');
    setPending(true);
    try {
      await action('calibrate', { live, key: key || undefined, contexts, effort });
      await update();
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  }
  const report = job.report || job.saved?.[0];
  const recommendations = recommend(job, host, key, contexts, effort);
  return (
    <>
      <section className="panel tune">
        <div className="panel-heading">
          <h2>Find a working configuration</h2>
          <span className="small-label">LM STUDIO</span>
        </div>
        <label className="field">
          <span>Installed chat models</span>
          <select disabled={busy} value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">All installed chat models</option>
            {host?.models.map((m) => (
              <option value={m.key} key={m.key}>
                {m.name} · {m.params} · {m.quant || m.format}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Reasoning request</span>
          <select disabled={busy} value={effort} onChange={(e) => setEffort(e.target.value)}>
            {['auto', 'default', 'none', 'low', 'medium', 'high'].map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Context lengths</legend>
          {[8192, 16384, 24576, 32768, 65536].map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                disabled={busy}
                checked={contexts.includes(n)}
                onChange={() =>
                  setContexts(
                    contexts.includes(n)
                      ? contexts.filter((x) => x !== n)
                      : [...contexts, n].sort((a, b) => a - b),
                  )
                }
              />
              {n / 1024}K
            </label>
          ))}
        </fieldset>
        <p>
          Estimate memory first, or measure each fitting setting with one request at a time. Each trial loads
          a temporary model, checks arithmetic, code tracing and lookup, then unloads it. Existing models stay
          untouched.
        </p>
        <div className="tune-actions">
          <button className="secondary" disabled={disabled} onClick={() => run(false)}>
            Estimate memory
          </button>
          <button
            className="primary compact"
            disabled={disabled || !host?.port || host?.loaded.length > 0}
            onClick={() => run(true)}
          >
            Measure settings
          </button>
          {job.busy && (
            <button
              className="secondary"
              onClick={() => action('stopCalibration').catch((e) => setError(e.message))}
            >
              Stop after trial
            </button>
          )}
        </div>
        {!host?.available && host && <p>Install the LM Studio CLI or set LMS_BIN before starting Studio.</p>}
        {host?.loaded.length > 0 && !busy && <p>Unload existing models in LM Studio before measuring.</p>}
        {active && <p>Wait for the active benchmark to finish.</p>}
        <p role="status">{job.error || job.label}</p>
      </section>
      <Recommendations recommendations={recommendations}/>




















      <ReportPanel report={report} job={job}/>

    </>
  );
}

function Export({ report }) {
  return (
    <button
      className="secondary"
      onClick={() => {
        const url = URL.createObjectURL(
          new Blob([exportJson(report)], { type: 'application/json' }),
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = 'calibration-' + report.createdAt.slice(0, 10) + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}
    >
      Export JSON
    </button>
  );
}

export function MachineComparison({ reports, imported, setImported, setError }) {
  async function read(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 2e6) throw Error();
      const report = JSON.parse(await file.text());
      reportRows(report);
      setImported((prev) => [report, ...prev]);
      setError('');
    } catch {
      setError('Choose a measured local-calibration-v1 report under 2 MB.');
    }
  }
  const records = [
    ...new Map([...imported, ...reports.filter((r) => r.live)].map((r) => [r.createdAt, r])).values(),
  ];
  const groups = configurations(records);
  return (
    <section className="panel tune">
      <div className="panel-heading">
        <h2>Compare machines</h2>
        <label className="secondary">
          Import JSON
          <input className="sr-only" type="file" accept=".json" onChange={read} />
        </label>
      </div>
      <p>
        Measure in Optimize on each machine, then import its report here. Compare the same model, format,
        quantization and settings. Imported files stay in this tab.
      </p>
      {!!imported.length && (
        <button className="text-button" onClick={() => setImported([])}>
          Clear imports
        </button>
      )}
      {!!groups.length && (
        <article>
          <h3>Settings across runs</h3>
          <p>
            Ranked by median work time. Every attempt must pass all three checks to qualify. Compare matching
            formats and reasoning requests before drawing hardware conclusions.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Machine', 'Model', 'Context', 'Offload', 'Reasoning', 'Passed', 'Median work'].map(
                    (t) => (
                      <th key={t}>{t}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.key}>
                    <td>{g.hardware.gpu || g.hardware.cpu}</td>
                    <td>
                      {g.model.key}
                      <small>
                        {g.model.format} · {g.model.quant}
                      </small>
                    </td>
                    <td>{g.trial.context / 1024}K</td>
                    <td>{g.trial.offload}</td>
                    <td>{g.trial.reasoning || '—'}</td>
                    <td>
                      {g.times.length}/{g.attempts}
                    </td>
                    <td>
                      <strong>{g.qualified ? seconds(g.median) : 'Incomplete'}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {records.map((r) => (
        <article key={r.createdAt}>
          <div className="panel-heading">
            <h3>
              {r.hardware.gpu || r.hardware.cpu} · {memory(r.hardware.hostMemoryBytes)} RAM
            </h3>
            <Export report={r} />
          </div>
          <p>
            {r.hardware.platform} · {new Date(r.createdAt).toLocaleString()}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Model', 'Context', 'Offload', 'Reasoning', 'Checks', 'Load', 'Work'].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reportRows(r).map((t, j) => (
                  <tr key={j}>
                    <td>{t.model}</td>
                    <td>{t.context / 1024}K</td>
                    <td>{t.offload}</td>
                    <td>{t.reasoning}</td>
                    <td>{t.passed}/3</td>
                    <td>{seconds(t.loadMs)}</td>
                    <td>{seconds(t.elapsedMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ))}
    </section>
  );
}

function ReportPanel({ report, job }) {
  return <>
      {report && (
        <section className="panel tune">
          <div className="panel-heading">
            <h2>{report.live ? 'Measured settings' : 'Memory estimates'}</h2>
            {!job.busy && <Export report={report} />}
          </div>
          <p>
            {report.hardware.gpu || report.hardware.cpu} · {new Date(report.createdAt).toLocaleString()}
          </p>
          {report.results.map((r) => (
            <article key={r.model.key}>
              <h3>
                {r.model.name} · {r.model.params} · {r.model.quant}
              </h3>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Context',
                        'Offload',
                        'GPU est.',
                        'Total est.',
                        'Checks',
                        'Thinking tokens',
                        'Load',
                        'Work',
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.estimates
                      .filter(
                        (e) =>
                          e.fits ||
                          (!r.estimates.some((x) => x.context === e.context && x.fits) &&
                            r.estimates.findLast((x) => x.context === e.context) === e),
                      )
                      .map((e) => {
                        const trial = r.trials.find((t) => t.context === e.context);
                        return (
                          <tr key={e.context}>
                            <td>{e.context / 1024}K</td>
                            <td>{e.offload}</td>
                            <td>{e.gpu?.toFixed(2) ?? '—'}</td>
                            <td>{e.total?.toFixed(2) ?? '—'}</td>
                            <td>
                              {!e.fits
                                ? 'No safe estimate'
                                : trial?.error ||
                                  (trial ? trial.samples.filter((s) => s.pass).length + '/3' : '—')}
                            </td>
                            <td>
                              {trial?.samples?.some((s) => s.thinking != null)
                                ? trial.samples.reduce((n, s) => n + (s.thinking ?? 0), 0)
                                : '—'}
                            </td>
                            <td>{seconds(trial?.loadMs)}</td>
                            <td>{seconds(trial?.elapsedMs)}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              {r.best && (
                <>
                  <p>
                    <b>Fastest passing trial</b> · {r.best.context / 1024}K · reasoning {r.best.reasoning} ·{' '}
                    {seconds(r.best.elapsedMs)}
                  </p>
                  <code>{loadCommand(r)}</code>
                </>
              )}
              {!r.estimates.length && <p>No estimates yet. Check the supported context lengths.</p>}
            </article>
          ))}
          <p>
            Memory in GiB. The fastest complete set of three correct answers wins. Load time is separate.
            These short probes do not test full-window recall or sustained workload speed.
          </p>
        </section>
      )}
  </>;
}

function recommend(job, host, key, contexts, effort) {
  const saved = configurations(
    job.saved.filter(
      (r) =>
        r.live &&
        r.hardware.cpu === host?.hardware.cpu &&
        r.hardware.gpu === host?.hardware.gpu &&
        r.hardware.hostMemoryBytes === host?.hardware.hostMemoryBytes,
    ),
  );
  const selectedContexts = new Set(contexts);
  return (host?.models || [])
    .filter((m) => !key || key === m.key)
    .map((m) => {
      const best = saved.find(
        (g) =>
          g.qualified &&
          g.model.key === m.key &&
          g.model.variant === m.variant &&
          g.model.sizeBytes === m.sizeBytes &&
          selectedContexts.has(g.trial.context) &&
          (effort === 'auto' || g.trial.reasoning === effort),
      );
      return best;
    })
    .filter(Boolean);
}

function Recommendations({ recommendations }) {
  return <>
      {recommendations.length > 0 && (
        <section className="panel tune">
          <h2>Best measured settings on this machine</h2>
          <p>
            Fastest passing median for each installed variant within the selected windows. Uncheck smaller
            windows if you need more context. Load time is separate.
          </p>
          {recommendations.map((g) => (
            <article key={g.key}>
              <h3>
                {g.model.name} · {g.trial.context / 1024}K · {seconds(g.median)}
              </h3>
              <p>
                {g.trial.reasoning} reasoning · {g.times.length}/{g.attempts} complete trials ·{' '}
                {g.trial.gpu?.toFixed(2) ?? '—'} GiB estimated GPU memory
              </p>
              <code>{loadCommand({ model: g.model, best: g.trial })}</code>
            </article>
          ))}
        </section>
      )}
  </>;
}
