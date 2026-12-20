import { defineAction } from '@agent-native/core/action';
import { z } from 'zod';
import { inspect } from './lib/machine.mjs';
import { begin, savedReports } from './lib/calibration.mjs';
import { RunSchema } from './lib/config.mjs';

// One set of typed Agent-Native actions serves the UI and local API.
export function createActions(manager) {
  return {
    machine: defineAction({
      description: 'Inspect local hardware and LM Studio',
      schema: z.object({}),
      run: inspect,
    }),
    calibrate: defineAction({
      description: 'Estimate or measure local settings',
      schema: z
        .object({
          key: z.string().max(200).optional(),
          live: z.boolean(),
          effort: z.enum(['auto', 'default', 'none', 'low', 'medium', 'high']).default('auto'),
          contexts: z
            .array(z.union([8192, 16384, 24576, 32768, 65536].map((v) => z.literal(v))))
            .min(1)
            .max(5),
        })
        .strict(),
      run: (input) => begin(manager, input),
    }),
    calibration: defineAction({
      description: 'Read calibration progress',
      schema: z.object({}),
      run: () => {
        const { busy, label, error, report } = manager.calibration || {};
        return { busy, label, error, report, saved: busy ? [] : savedReports(manager.directory) };
      },
    }),
    stopCalibration: defineAction({
      description: 'Stop after this trial',
      schema: z.object({}),
      run: () => {
        manager.calibration?.controller.abort();
        return { stopping: true };
      },
    }),
    discoverModels: defineAction({
      description: 'List models available on a local inference server',
      schema: z.object({ endpoint: z.string() }),
      run: async ({ endpoint }) => (await import('./lib/runner.mjs')).discoverModels(endpoint),
    }),
    health: defineAction({
      description: 'Check the local task runner',
      schema: z.object({}),
      run: () => manager.health(),
    }),
    listRuns: defineAction({
      description: 'List saved benchmark runs',
      schema: z.object({}),
      run: () => manager.list(),
    }),
    startRun: defineAction({
      description: 'Start a local benchmark attempt with fixed configuration',
      schema: RunSchema,
      run: (input) => manager.start(input),
    }),
    cancelRun: defineAction({
      description: 'Cancel a benchmark and clean up its task environments',
      schema: z.object({ id: z.string().uuid() }),
      run: ({ id }) => manager.cancel(id),
    }),
    getRun: defineAction({
      description: 'Inspect progress and results for a run',
      schema: z.object({ id: z.string().uuid() }),
      run: ({ id }) => manager.detail(id),
    }),
    getFile: defineAction({
      description: 'Read a saved transcript, artifact or verifier log',
      schema: z.object({ id: z.string().uuid(), path: z.string().max(1000) }),
      run: ({ id, path }) => manager.file(id, path),
    }),
  };
}
