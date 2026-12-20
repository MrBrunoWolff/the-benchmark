export function loadCommand({ model, best }) {
  return [
    'lms load',
    model.key,
    '--context-length',
    best.context,
    '--parallel 1',
    best.offload === 'auto' ? '' : '--gpu ' + best.offload,
  ]
    .filter(Boolean)
    .join(' ');
}

export function reportRows(report) {
  if (
    report?.suite !== 'local-calibration-v1' ||
    report.live !== true ||
    typeof report.createdAt !== 'string' ||
    typeof report.hardware?.platform !== 'string' ||
    !Number.isFinite(report.hardware.hostMemoryBytes) ||
    ![report.hardware.cpu, report.hardware.gpu].every((x) => x == null || typeof x === 'string')
  )
    throw Error('Invalid calibration');
  if (
    !Array.isArray(report.results) ||
    report.results.length > 200 ||
    !report.results.every(
      (r) =>
        [r?.model?.key, r?.model?.format, r?.model?.quant].every((x) => x == null || typeof x === 'string') &&
        Array.isArray(r.trials) &&
        r.trials.length <= 50 &&
        r.trials.every((t) => !t.samples || Array.isArray(t.samples)),
    )
  )
    throw Error('Invalid model results');
  return report.results.flatMap(({ model, trials }) =>
    trials.map((t) => {
      if (
        !Number.isInteger(t.context) ||
        typeof t.offload !== 'string' ||
        typeof model.key !== 'string' ||
        (t.reasoning != null && typeof t.reasoning !== 'string')
      )
        throw Error('Invalid trial');
      return {
        model: [model.key, model.format, model.quant].filter(Boolean).join(' · '),
        context: t.context,
        offload: t.offload,
        reasoning: t.reasoning,
        passed: t.samples?.filter((s) => s.pass === true).length ?? 0,
        loadMs: t.loadMs,
        elapsedMs: t.elapsedMs,
      };
    }),
  );
}

// Compare only identical model variants and probe settings. Retain every attempt
// so a fast successful retry cannot hide an earlier failure.
export function configurations(reports) {
  const groups = new Map();
  for (const report of reports) {
    const h = report.hardware;
    for (const { model, trials } of report.results) {
      for (const t of trials) {
        const key = JSON.stringify([
          h.cpu,
          h.gpu,
          h.platform,
          h.hostMemoryBytes,
          h.gpuBytes,
          model.key,
          model.variant,
          model.format,
          model.quant,
          model.sizeBytes,
          t.context,
          t.offload,
          t.reasoning,
          t.engine,
          t.flashAttention,
        ]);
        if (!groups.has(key)) groups.set(key, { key, hardware: h, model, trial: t, times: [], attempts: 0 });
        const group = groups.get(key);
        group.attempts++;
        if (
          !t.error &&
          Number.isFinite(t.elapsedMs) &&
          t.elapsedMs > 0 &&
          t.samples?.length === 3 &&
          ['split', 'trace', 'lookup'].every((task) =>
            t.samples.some((s) => s.task === task && s.pass === true),
          )
        )
          group.times.push(t.elapsedMs);
      }
    }
  }
  return [...groups.values()]
    .map((g) => {
      const times = g.times.sort((a, b) => a - b);
      const i = Math.floor(times.length / 2);
      const median = times.length === 0 ? null : times.length % 2 ? times[i] : (times[i - 1] + times[i]) / 2;
      return { ...g, median, qualified: g.attempts === times.length };
    })
    .sort(
      (a, b) => Number(b.qualified) - Number(a.qualified) || (a.median ?? Infinity) - (b.median ?? Infinity),
    );
}
