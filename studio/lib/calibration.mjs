import { join } from 'node:path';
import { writeFileSync, renameSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readJson } from './results.mjs';
import { optimize } from './optimize.mjs';

export function savedReports(directory) {
  return readdirSync(directory)
    .filter((name) => /^calibration-[a-f0-9-]+\.json$/.test(name))
    .map((name) => readJson(join(directory, name)))
    .filter((r) => r?.suite === 'local-calibration-v1')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function begin(manager, options) {
  if (manager.calibration?.busy || manager.active || manager.queue.length || manager.setupPromise)
    throw Error('Wait for the current run to finish.');
  const controller = new AbortController();
  const job = (manager.calibration = { busy: true, label: 'Inspecting hardware…', controller });
  job.done = optimize({
    ...options,
    signal: controller.signal,
    progress(label, report) {
      if (!label.startsWith('{')) job.label = label;
      job.report = report;
    },
  })
    .then((report) => {
      const path = join(manager.directory, 'calibration-' + randomUUID() + '.json');
      writeFileSync(path + '.tmp', JSON.stringify(report, null, 2));
      renameSync(path + '.tmp', path);
      job.label = 'Complete';
    })
    .catch((error) => {
      job.error = controller.signal.aborted ? 'Stopped after current trial.' : error.message;
    })
    .finally(() => {
      job.busy = false;
    });
  return { busy: true };
}
