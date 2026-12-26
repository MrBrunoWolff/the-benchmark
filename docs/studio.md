# Benchmark Studio

[Project overview](../README.md)

## Local benchmark Studio (0.7)

The optional Studio adds a local UI for independently verified coding and file-based
agent tasks. It also runs the existing prefill, generation, concurrency, agentic,
and System One phases. The original CLI remains dependency-free.

```bash
bunx the-benchmark studio
# Or:
npx -y the-benchmark studio
# Open http://localhost:4310
```

Studio requires Node 22.22+ (Node 24 recommended), npm, and a local model server.
The first launch installs and builds the optional UI in
`~/.cache/the-benchmark/<source-hash>/`; subsequent launches reuse it. No checkout,
global installation, Python installation, or manual setup command is needed.

For **verified tasks**, start Docker Desktop (or the Docker daemon), select your
model and tasks in the UI, and click **Run benchmark**. Studio automatically
installs a pinned, checksum-verified uv binary, downloads Python 3.12, installs
Harbor, and builds the pinned Pi image in its own local runtime. Setup progress
and errors appear in the UI, and a failed setup can be retried by clicking Run.
Initial setup needs internet access and may take several minutes. The first task
run also builds Harbor's network policy sidecar and verifier images; subsequent
inference and grading use local services and cached container images.
Serving performance benchmarks do not require Docker.

Automatic task setup supports macOS and Linux on x64/ARM64. Verified tasks are
currently tested on macOS with Docker Desktop; the host bridge must resolve
`host.docker.internal`. Native Linux and Windows task execution are not yet validated.

```bash
bunx the-benchmark studio --port 4321 --data-dir ./benchmark-results
bunx the-benchmark studio --setup # optionally prepare verified tasks before opening the UI
```

Runs default to `out/studio` in the directory where you launch the command.
`--data-dir` (or `BENCHMARK_DATA_DIR`) selects persistent storage independent of the
UI cache. `BENCHMARK_CACHE_DIR` overrides the optional runtime cache location.
The `ui` subcommand and `--ui` are aliases for `studio`.

Development from a checkout remains available:

```bash
git clone https://github.com/MrBrunoWolff/the-benchmark.git
cd the-benchmark
npm run studio:setup
npm run studio
```

Start Ollama or load a model in LM Studio and enable its local server. In Studio,
choose the endpoint, refresh models, and select your downloaded model.
Ollama defaults to `http://localhost:11434`, LM Studio to `http://localhost:1234`.
Future downloaded models use the same adapter; models must support OpenAI-compatible
streaming chat and native tool calls. No cloud credentials are needed. Set the
context window to match the server, and keep output tokens below that window.
Reasoning settings are requests to the server; support depends on the model/backend.
Studio labels off as a request and reports thinking in saved transcripts. Output
budgets up to 32,768 tokens per turn are available; the default remains 4,096.
The context includes prompts, tool results, conversation history and generated output.

The layers have separate jobs:

| Layer                        | Role                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| Agent-Native actions + React | Local setup, progress, histories, comparisons, file inspection and JSON exports        |
| Harbor 0.24.0                | Fresh task environments, attempts, deadlines, artifact collection and separate grading |
| Pi 1.0.4                     | Agent loop with real read, write, edit and bash tools                                  |
| Ollama / LM Studio           | Inference on your machine using the selected local model                                   |

Docker is needed for **verified tasks**, because an agent executes commands and
edits files in a disposable workspace. Agent containers can contact the local
model host bridge; verifier containers have no network access and hold their own
checks. Your repository and personal files are not mounted into those workspaces.
Docker is not required for the existing CLI speed benchmarks.

`tasks/local-v1` starts with two coding tasks (exact bill splitting and CSV parsing)
and one operations task (support ticket routing). These three fixtures are an
integration/smoke suite, **not a broad coding leaderboard**. A pass means the saved
artifact passed independent functional checks; an agent's completion message does
not determine its score. Setup errors, execution errors, and missing grades appear
separately; success is passes divided by all planned attempts. The exported gradedRate counts only independently graded passes and failures. Always
review errors and completion counts alongside the percentage. Turn and time budgets
are recorded, and automatic trial retries are disabled.

### Engineering Tasks

1. Start Studio from the checkout with `npm run studio`. Choose a local model,
   then **Engineering Tasks · baseline** under **Task suite**. All 20 tasks are
   selected. Choose a skill group to start with five.
2. Run the benchmark. Once it finishes, select **Run guided** to reuse the model,
   task selection, repeats and budgets. Each guided prompt appends one pinned skill.
3. Select both runs in **Compare**. Read passes per planned attempt by skill,
   then inspect individual cases, errors, time and token counts. A five-task
   group with two repeats has ten planned attempts in each mode. Keep the
   server settings fixed and alternate run order over repeated experiments.

| Skill | Five reduced tasks |
| --- | --- |
| debug-runtime | npm version responses, publish polling, 3D scaffolding, memory units, D1 bindings |
| engineering-rigor | Worker traffic allocation, JS chunk budgets, model inventory, shared memory, success rates |
| hillclimb | Holiday and place limits, event lookup, unread counts, trial aggregation |
| update-skill-sources | Tree integrity, regular files, catalog drift, license changes, review exit codes |

These offline JavaScript exercises use synthetic inputs. Tasks adapted from
the-benchmark, the-starter-kit and the-skills cite public revisions and files.
Other tasks use descriptive categories. Some cases introduce a
regression or batch a real operation to create a measurable exercise. Optimization
checks count input array reads. They do not establish a wall-clock improvement.

The npm package includes these offline tasks and the skill snapshots so guided
runs need no external skill checkout. It does not bundle saved runs or model data.
The guided text comes from the-skills revision `5dcf7c1`, with its license in
`tasks/fleet-v1/skills`. The experiment measures the effect of providing those
instructions on task outcomes. It does not test automatic skill selection,
workflow compliance or changes in live repositories. Treat small differences
as preliminary. The full task hashes include prompt text and will differ across
modes. Check that verifier hashes match and that the same source revision was used.

Studio generates isolated Harbor tasks under each run's `fixtures/` directory.
Only starter files and a public example go into the agent image. A solution
must pass all checks, including hidden cases. Run
`node --test studio/tests/fleet.test.mjs` from the checkout after Studio setup
to verify the paired inputs and grade both broken and reference implementations
without Docker or model calls.

### Saved runs and comparisons

Runs are serialized to avoid competing for the same GPU. History, task hashes,
configuration, available model digest/runtime metadata and host hardware, Harbor
results, Pi trajectories, verifier logs and artifacts remain
in the selected run directory (`out/studio/<run-id>/` by default). Compare the same task selection, suite revision, harness,
budgets, server configuration and hardware. Model IDs alone do not identify exact
weights or quantization; keep your server's model configuration when reporting scores.
A cancelled run retains its logs; restarting Studio marks unfinished runs interrupted.

Open **Compare** to select saved verified runs. The charts require two runs.
Selecting another run for the same model and skill mode replaces the previous selection.
Grouped bars show verified passes divided by planned attempts and median execution
time for passing attempts only. Errors, missing results and tasks absent from a
run remain explicit in the task table. Click a bar or table result to inspect the
run's transcripts, artifacts and verifier output. Configuration differences list
the affected settings, including budgets, repeats, task/harness versions and the
recorded environment. Missing server metadata cannot establish compatibility;
review quantization and server settings before drawing conclusions.

**Functional checks** shows the labelled checks within each task, including
expected and actual values for failed assertions. Every check runs even after an
earlier assertion fails. A task still passes only when every check passes; the
partial check count is diagnostic and does not replace the verified task score.
Check totals combine only reports that were actually recorded, and show attempt
coverage so missing reports are not mistaken for zero or full credit.

Historical runs without per-check reports show **Details unavailable**. A separate
`verifier/check-replay.json` can hold diagnostics from explicitly replaying saved
artifacts against the current verifier. Studio labels these as **artifact replay**
and preserves the original reward, task status, transcripts and verifier logs.
Reports record a verifier hash and evaluation time; differing known check verifier
revisions are listed among comparison differences. A replay is not a new model attempt.

The older `agentic` phase remains a tool-calling/latency smoke test with a virtual
filesystem. Use **Verified tasks** for actual command execution and outcome scoring.
All CLI runs now save `results.json` alongside their HTML report.

The UI uses Agent-Native's typed action layer; it does not include a separate cloud
assistant or require an Agent-Native hosted service. Alternative harnesses can be
added through Harbor agent adapters, keeping the tasks and graders independent.

```bash
npm run studio:test     # local runner and API regression checks
npm run studio:build    # build the optional UI
node studio/server.mjs --production
npm test                # existing CLI regression suite
```

New Studio benchmarks default to 4,096 output tokens per turn, a 600-second task
time limit and a 16,384-token fallback context window. Match the context window to your
local server's capacity in **Advanced**; this setting does not resize the server's
context or guarantee that a model completes a task correctly.

If a task fails, inspect its outcome, transcript and saved artifact. Studio labels
output-token truncation separately from the turn budget and shows tool errors.
A final response with `finish_reason: length` can end before a valid write/edit call,
leaving the original broken file unchanged. For a new attempt, increase **Advanced →
Output tokens / turn** and the task time limit together; **Run again** preserves the
previous budgets. Zero temperature can reproduce the same failure across attempts.
A server-side tool-decoding error (for example a missing function-call wrapper) is
an execution error, not evidence that the resulting code failed functional checks.
These diagnostics do not change the checks or the score.

Adapter revision 2 marks intentional turn-cap cancellations so Harbor can grade
the saved artifact. Provider failures still count as execution errors. Historical
runs keep their original outcomes; compare the recorded adapter revision as well
as budgets. `npm run harness:test` checks the Python result protocol. The opt-in
`harness/tests/pi-runtime.mjs` fixture checks the pinned Pi runtime inside Docker
with a local mock provider and no external network.

The npm package ships the Studio sources and pinned dependency lockfile alongside
the dependency-free CLI. UI dependencies are installed only when Studio is launched.
Compiled binaries continue to ship only the lightweight CLI.

## Calibration and hardware comparison

Start with `node cli.mjs optimize --detect`. Use the native LM Studio CLI on the host that runs inference. Studio searches the user's LM Studio bin directory and PATH. On WSL it calls Windows `lms.exe` and PowerShell through interop. Set `LMS_BIN` to the executable path when needed. Discovery may start LM Studio's background service. It does not start the HTTP server or download weights.

The Windows probe reads the display adapter with the largest reported dedicated memory and host physical memory. WSL memory is displayed separately. Native Apple silicon uses the chip name and shared physical memory, including MacBook Pro models. Native Linux probes NVIDIA or DRM VRAM. For multiple GPUs, integrated graphics, virtualization and shared-memory PCs, verify the reported device and capacity before relying on the estimate. Unknown capacity prevents automatic placement. On Apple silicon, use a native arm64 Node installation.

### From the checkout

```sh
# Plan only, without inference
node cli.mjs optimize --contexts 8192,16384,32768

# Use the same command on each machine, changing the output filename
node cli.mjs optimize --measure --contexts 16384,32768 --reasoning low > mac.json
```

Alternatively, open **Optimize** in Studio. Pick one installed model or all chat models. Choose the context lengths that can hold your largest prompt plus the reply budget. Supported lengths are 8192, 16384, 24576, 32768 and 65536. Estimate memory first. For live measurements start the LM Studio server on loopback with an empty model list. The CLI checks the local inventory and port, loads one temporary instance, confirms its identifier, context and parallelism through the local v1 API, and unloads only its own identifier. A five-minute idle TTL backs up the unload. Stop takes effect between trials. Existing model sessions are never deliberately unloaded. A server requiring authentication cannot be measured by this local-only adapter.

The planner tries full GPU offload first and progressively reduces it until the estimate leaves 1.5 GiB for desktop use. It reserves the greater of 6 GiB or 20% of system RAM, counting shared memory once. Apple silicon uses automatic placement. The estimator does not measure live GPU consumption. Verify actual memory pressure separately. Unsupported estimates, unavailable tools or insufficient memory can leave a model without a candidate.

Each trial runs one request at a time with a 512-token cap and a 60-second deadline per request. Auto requests low reasoning when advertised, then off if supported, otherwise the server default. Servers may ignore this request. Inspect thinking counts where available. Reported work time includes the first request after load. The three strict JSON checks cover cent allocation, JavaScript evaluation and retrieving one entry from a synthetic route table. Only a complete, correct set with normal stop reasons qualifies. The fastest passing set in a sweep is a starting point. Each context gets one placement and one trial. Repeat before deciding. Full-context recall, sustained load, agent reliability and the effects of individual settings need separate tests.

**Compare** reads local Studio reports and imports measured JSON from other machines in memory. Report exports include hardware and model metadata, estimates, timings and outcomes. Studio replaces home directories in exported run and calibration JSON with `~`. Local files retain their original paths. Review logs, prompts and model metadata before sharing. Grouped medians keep failed attempts visible. Use the same model variant, quantization, context, reasoning, backend and workloads for hardware comparisons. The reports do not prove identical model weights. Compare native best settings separately when optimizing each platform. No results are sent to a central service.

To reproduce a chosen setting, unload existing models and run the displayed load command. Select the corresponding reasoning request in Benchmark. Refresh hardware after loading. Studio uses the detected context for LM Studio task runs when available and rejects oversized task windows when the server provides a smaller limit.
