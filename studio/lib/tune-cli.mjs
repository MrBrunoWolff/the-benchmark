import { inspect } from './machine.mjs';
import { optimize } from './optimize.mjs';
import { parseArgs } from 'node:util';

export async function tune(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      model: { type: 'string' },
      contexts: { type: 'string' },
      reasoning: { type: 'string' },
      measure: { type: 'boolean' },
      detect: { type: 'boolean' },
    },
  });
  const contexts = values.contexts?.split(',').map(Number);
  if (
    contexts &&
    (contexts.length > 5 ||
      new Set(contexts).size !== contexts.length ||
      contexts.some((n) => ![8192, 16384, 24576, 32768, 65536].includes(n)))
  )
    throw Error('Choose unique context lengths from 8192,16384,24576,32768,65536.');
  if (values.reasoning && !['auto', 'none', 'low', 'medium', 'high', 'default'].includes(values.reasoning))
    throw Error('Choose auto, default, none, low, medium or high reasoning.');
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  const result = values.detect
    ? await inspect()
    : await optimize({
        key: values.model,
        live: values.measure,
        contexts,
        effort: values.reasoning,
        signal: controller.signal,
        progress: (message) => console.error(message),
      });
  console.log(JSON.stringify(result, null, 2));
}
