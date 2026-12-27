# the-benchmark

Benchmark local models, optimize LM Studio settings for your hardware and compare verified work across configurations.

[![npm](https://img.shields.io/npm/v/the-benchmark?style=flat-square)](https://www.npmjs.com/package/the-benchmark)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)

## Benchmark → Optimize → Compare

1. **Benchmark** a loaded model with serving tests or independently graded agent tasks.
2. **Optimize** memory placement and context length for installed LM Studio models. Inspect memory estimates without loading weights, or run three checked requests per configuration.
3. **Compare** downloaded reports from different machines and review successful work, errors, load time and latency.

### Compare Docker and Capsula

Run the same three Local foundations verifiers on identical inputs in fresh guests. Use Docker, [Capsula](https://capsula.run/workspaces/) or both.

```sh
CAPSULA_BIN=/path/to/launcher.mjs node cli.mjs tasks --backend both --runs 3 --out comparison.json
```

Add `--reuse-capsula` to keep a single offline VM warm between bundled tasks. Each trial uses a clean workspace. Add `--reuse-runtime` as well to keep Bun running for trusted bundled fixtures. This changes the verifier process layout on both backends. The default input is the reference solution. Add `--model MODEL` for a local single-response model run, or `--artifacts DIR` to grade existing answers. Capsula needs Node 24+ and `CAPSULA_BIN` set to its CLI executable. See [portable tasks](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/cli.md#portable-local-v1-tasks) for the measurements and limitations. Studio’s multi-turn agent tasks continue to use Docker.

### Try the optimizer

```sh
npx -y the-benchmark optimize --detect
npx -y the-benchmark optimize
npx -y the-benchmark optimize --measure --contexts 16384,32768 --reasoning low > desktop.json
```

Use Node 22.22+ with the LM Studio CLI available. For measurements, enable the local server and unload existing models. Add `--model MODEL_KEY` to select a single model. The default estimate scans installed chat models, including newly downloaded ones. No Docker or cloud key is needed for calibration. See [calibration and hardware comparison](docs/studio.md#calibration-and-hardware-comparison).

## Quick start

Load a model in Ollama or enable LM Studio’s local server, then run:

```sh
npx -y the-benchmark
# Or with Bun:
bunx the-benchmark
```

The published CLI runs on Node.js 18 or later without Bun. You can also launch it with `bunx`. It detects a running local backend; pass `--target ollama` or `--target lmstudio` for unattended runs when both are available. Other OpenAI-compatible endpoints can be selected explicitly:

```sh
npx -y the-benchmark --url http://localhost:8080
npx -y the-benchmark --phases concurrent --concurrency 1,2,4,8
npx -y the-benchmark --phases agentic
```

For the local UI:

```sh
npx -y the-benchmark studio
```

Open [localhost:4310](http://localhost:4310). Studio requires Node.js 22.22 or later and npm; its first launch installs the optional UI. Independently verified tasks also require Docker and internet access for initial runtime setup. Native Linux and Windows verified-task execution are not yet validated; see the [Studio guide](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/studio.md).

Both modes work directly from the package, without cloning or a global install:

| Mode | npm | Bun |
| --- | --- | --- |
| CLI only | `npx -y the-benchmark` | `bunx the-benchmark` |
| Local UI | `npx -y the-benchmark studio` | `bunx the-benchmark studio` |
| Help | `npx -y the-benchmark --help` | `bunx the-benchmark --help` |

In Studio, **Compare** charts saved runs by task. Select one
run per model and skill mode to compare two configurations side by side.
The charts show passes out of all planned attempts and median time for passing
attempts, with configuration differences and errors visible alongside the results.

## Features

- Dependency-free CLI for Ollama, LM Studio and compatible servers.
- Context-depth and concurrency sweeps, streaming metrics and HTML/JSON reports.
- A tool-calling smoke test with a virtual filesystem.
- Optional Studio with run history, comparison and separately graded task artifacts.
- Decision-model comparisons for Jev and Cloudflare Clef.

Studio defaults to three smoke tasks. The optional **Engineering Tasks** suite adds
20 exercises and 95 deterministic checks. Run a baseline, then choose
**Run guided** to repeat the same work with the matching skill instructions.
[See the evaluation protocol](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/studio.md#engineering-tasks).

## Scripts

For development, clone the repository and install with `bun install --frozen-lockfile`. These commands run from the checkout:

| Command                | Description                                     |
| ---------------------- | ----------------------------------------------- |
| `bun run bench`        | Run the default CLI benchmark                   |
| `bun run concurrent`   | Run a concurrency sweep                         |
| `bun run agentic`      | Run the tool-calling smoke test                 |
| `bun run studio:setup` | Install and build the optional Studio UI        |
| `bun run studio`       | Start Studio                                    |
| `bun run studio:test`  | Test the Studio runner and API                  |
| `bun run test`         | Run CLI regression tests                        |
| `bun run check:ci`     | Run the complete repository validation contract |

## Development

See the [CLI reference](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/cli.md), [Studio guide](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/studio.md), [decision-model guide](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/decision-models.md) and [recorded results](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/results.md). The [column naming proposal](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/cli-column-proposal.md) is a design discussion, not current CLI behavior.

Repository development uses Bun 1.5.0. For maintainer validation, see [QUALITY.md](https://github.com/MrBrunoWolff/the-benchmark/blob/main/QUALITY.md). Bun’s release-age policy can select an older eligible CLI; pin a version to check it explicitly, wait for it to age, or use npm. Reference guides are linked from GitHub so they remain accessible from the npm package.

## Latest recorded results

Muse Glimmer 1.5 ran on December 19, 2026. The December 7 runs used the
same Ryzen 7 5800X3D / Radeon RX 7900 XT host, LM Studio, task fixtures
and grading budgets. Context lengths, quantization and flash attention
settings differed.

| Measurement | Muse Glimmer 1.5 | Qwen4 35B-A3B | Inkling 2 Mini |
| --- | ---: | ---: | ---: |
| Verified tasks | 3/3 passed, 38/38 checks | 2/3 passed, 37/38 checks | 2/3 passed on retry, 38/38 checks |
| Median generation | 36.40 tok/s | 34.77 tok/s | 37.24 tok/s |
| Median time to first token | 0.37 s | 0.74 s | 11.80 s |
| Estimated prefill, largest prompt | 673.5 tok/s | 277.6 tok/s | 33.8 tok/s |
| Aggregate throughput, two requests | 38.8 tok/s | 42.2 tok/s | 13.7 tok/s |
| Aggregate throughput, four requests | 89.3 tok/s | 4 timed out | 4 timed out |

Muse completed all four concurrent requests in 8.6 seconds. The earlier
runs reached the 180-second deadline at that level.

Muse produced [nine renderable SVGs](https://github.com/MrBrunoWolff/the-benchmark/blob/main/results/2026-12-19-lmstudio-muse-glimmer-1.5/gallery-svg-low-4096.png)
with low reasoning and 4,096 tokens per icon. The original run with
server-default reasoning and 900 tokens per icon produced none.

Inkling's initial task run had three connection errors. On retry, bill
splitting and ticket triage finished and passed. The CSV agent hit the task
deadline, and its saved parser passed all 13 checks.

[Recorded results and comparison](https://github.com/MrBrunoWolff/the-benchmark/blob/main/docs/results.md)
· [Muse verified tasks](https://github.com/MrBrunoWolff/the-benchmark/blob/main/results/2026-12-19-lmstudio-muse-glimmer-1.5/verified-8192.json)
· [Qwen4 verified tasks](https://github.com/MrBrunoWolff/the-benchmark/blob/main/results/2026-12-07-lmstudio-qwen4-35b/verified-8192.json)
· [Inkling task rerun](https://github.com/MrBrunoWolff/the-benchmark/blob/main/results/2026-12-07-lmstudio-inkling-2-mini/verified-8192-retry.json).

For the default CLI prefill sizes, load a context larger than 8,192 tokens (for
example, 32,768) to leave room for the prompt and output. Match context, hardware,
backend settings and task budgets when comparing runs. Larger contexts can also
change memory use and concurrency.

## License

MIT — see [LICENSE](LICENSE).
