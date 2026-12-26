import test from 'node:test';
import assert from 'node:assert/strict';
import { exportJson } from '../lib/export.mjs';

test('downloads redact user directories in paths, logs and keys without modifying saved runs', () => {
  const linux = '/' + 'home/example-user';
  const mac = '/' + 'Users/Example Name';
  const windows = 'C:' + '\\Users\\Example Name';
  const report = {
    [linux + '/model']: [mac + '/file', windows + '\\report'],
    console: 'File "' + linux + '/run.py"\n' + windows + '\\log',
    score: 0.75,
    uri: 'file://' + linux + '/trial',
    remote: 'https://example.org/home/team/guide',
  };
  assert.deepEqual(JSON.parse(exportJson(report)), {
    '~/model': ['~/file', '~\\report'],
    console: 'File "~/run.py"\n~\\log',
    score: 0.75,
    uri: 'file:///~/trial',
    remote: report.remote,
  });
  assert.equal(report[linux + '/model'][0], mac + '/file');
});
