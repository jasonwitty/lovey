# Benchmarks

## Quick lookup

Every standard run (`standard-v1`, idle server, fresh engine restart unless noted). Medians of 3; prompt
and decode in tok/s. Prompt speed repeats within ~2% and is the reliable comparison; decode varies ~10%
between runs (sampling at temperature 1.0). All runs: engine 0.1.51 at `4b9e05a2`, gpu-unlock, 12/12
sanity checks unless noted. Model is Qwen3.8-Flash-Next unless it says Qwen3.6. Details and conclusions per group: [standard/README.md](standard/README.md).

| Date | Folder | Model / quant | Cap | RAM MT/s | vCPU (affinity) | Change tested | Prompt 4K | Prompt 16K | TTFT 16K | Decode short | Decode 4K | Decode 16K |
|---|---|---|---:|---:|---|---|---:|---:|---:|---:|---:|---:|
| 10-26 | [`0f07e24d`](standard/2026-10-26-standard-rtx-3090-0f07e24d) | IQ3_S | 250 W | 4800 | 16 (0-15) | warm baseline, 15 h uptime | 1,776 | 2,938 | 5.61 s | 130.7 | 123.2 | 124.5 |
| 10-26 | [`87dfe6da`](standard/2026-10-26-standard-rtx-3090-87dfe6da) | IQ3_S | 250 W | 4800 | 16 (0-15) | restart baseline | 1,712 | 2,881 | 5.71 s | 122.5 | 110.1 | 116.6 |
| 10-26 | [`1ecae1bc`](standard/2026-10-26-standard-rtx-3090-1ecae1bc) | IQ3_S | 250 W | 4800 | 16 (0-15) | `--adapt-async 1` | 1,712 | 2,870 | 5.73 s | 125.1 | 115.0 | 108.6 |
| 10-26 | [`5f934909`](standard/2026-10-26-standard-rtx-3090-5f934909) | IQ3_S | 250 W | 4800 | 16 (0-15) | `--pipeline-windows 2` | 1,705 | 2,878 | 5.71 s | 110.0 | 104.2 | 102.7 |
| 10-27 | [`92972582`](standard/2026-10-27-standard-rtx-3090-92972582) | IQ3_S | 250 W | 4800 | 16 (0-15) | `--prefill auto:32768` | 1,702 | 2,239 | 7.35 s | 122.7 | 111.6 | 105.9 |
| 10-27 | [`53bbc5d8`](standard/2026-10-27-standard-rtx-3090-53bbc5d8) | IQ3_S | 250 W | 4800 | 16 (0-15) | all three flags | 1,699 | 2,243 | 7.34 s | 121.1 | 121.7 | 113.4 |
| 10-27 | [`6a05efdc`](standard/2026-10-27-standard-rtx-3090-6a05efdc) | IQ3_S | 250 W | 4800 | 16 (0-15) | power cap, case closed | 1,719 | 2,897 | 5.69 s | 122.9 | 112.9 | 108.2 |
| 10-27 | [`5c64d992`](standard/2026-10-27-standard-rtx-3090-5c64d992) | IQ3_S | 275 W | 4800 | 16 (0-15) | power cap, case closed | 1,742 | 3,030 | 5.44 s | 125.3 | 115.3 | 116.1 |
| 10-27 | [`ae1396b5`](standard/2026-10-27-standard-rtx-3090-ae1396b5) | IQ3_S | 250 W | 4800 | 16 (0-15) | power cap, repeat | 1,712 | 2,887 | 5.71 s | 116.3 | 122.1 | 106.8 |
| 10-27 | [`16ea71d0`](standard/2026-10-27-standard-rtx-3090-16ea71d0) | IQ3_S | 275 W | 4800 | 16 (0-15) | power cap, repeat | 1,743 | 3,016 | 5.46 s | 114.2 | 111.6 | 111.0 |
| 10-27 | [`58540dcc`](standard/2026-10-27-standard-rtx-3090-58540dcc) | UD-Q4_K_XL | 275 W | 4800 | 16 (0-15) | quant | 846 | 1,918 | 8.57 s | 66.9 | 69.7 | 67.8 |
| 10-27 | [`3eb539d8`](standard/2026-10-27-standard-rtx-3090-3eb539d8) | UD-Q4_K_XL | 275 W | 4800 | 16 (0-15) | quant, repeat | 847 | 1,918 | 8.57 s | 65.7 | 68.9 | 76.3 |
| 10-30 | [`c5235db6`](standard/2026-10-30-standard-rtx-3090-c5235db6) | UD-Q4_K_XL | 275 W | 5600 | 20 (0-19) | RAM 5600 baseline | 851 | 1,928 | 8.53 s | 72.6 | 73.0 | 76.5 |
| 10-30 | [`671ef3cb`](standard/2026-10-30-standard-rtx-3090-671ef3cb) | UD-Q4_K_XL | 275 W | 5600 | **24 (0-23)** | vCPU layout (kept) | 852 | 1,929 | 8.52 s | 72.3 | 79.0 | 77.2 |
| 10-30 | [`1cf8a14a`](standard/2026-10-30-standard-rtx-3090-1cf8a14a) | UD-Q4_K_XL | 275 W | 5600 | 16 (0,2,…,14,16-23) | vCPU layout, no SMT sharing | 849 | 1,929 | 8.53 s | 75.1 | 74.2 | 80.9 |
| 10-30 | [`d0ca7f08`](standard/2026-10-30-standard-rtx-3090-d0ca7f08) | UD-Q4_K_XL | 275 W | 5600 | 8 (0,2,…,14) | vCPU layout, P-cores only | 849 | 1,928 | 8.53 s | 67.5 | 73.5 | 72.3 |
| 10-30 | [`6482c441`](standard/2026-10-31-standard-rtx-3090-6482c441) | Qwen3.6-35B UD-Q6_K_XL | 275 W | 5600 | 24 (0-23) | other model, one GPU | 807 | 834 | 19.62 s | 57.2 | 54.2 | 36.7 |
| 10-30 | [`2b4a2a0b`](standard/2026-10-31-standard-rtx-3090-2b4a2a0b) | Qwen3.6-35B Q8_0 | 275 W | 5600 | 24 (0-23) | other model, one GPU; **11/12** (engine crash) | 691 | 715 | 22.86 s | 68.9 | 62.7 | 40.5 |
| 10-30 | [`848332f9`](standard/2026-10-31-standard-rtx-3090-848332f9) | IQ3_S | 275 W | 5600 | 24 (0-23) | back to IQ3_S | 1,752 | 3,022 | 5.44 s | 122.2 | 112.2 | 112.9 |
| 10-30 | [`d1e7da0c`](standard/2026-10-31-standard-rtx-3090-d1e7da0c) | **IQ3_S** | 275 W | 5600 | 24 (0-23) | VM 200 RAM 112 → 96 GB (kept) | 1,747 | 3,009 | 5.46 s | 123.9 | 108.0 | 108.0 |
| 10-30 | [`c50d3b1f`](standard/2026-10-31-standard-rtx-3090-c50d3b1f) | **IQ3_S** | 275 W | 5600 | 24 (0-23) | 1 slot, + 4-at-once stage | 1,785 | 3,062 | 5.37 s | 125.0 | 114.2 | 109.7 |
| 10-30 | [`1bce6145`](standard/2026-10-31-standard-rtx-3090-1bce6145) | IQ3_S, `"parallel": 2` | 275 W | 5600 | 24 (0-23) | 2 slots, + 4-at-once stage | 1,613 | 2,893 | 5.69 s | 101.7 | 103.0 | 105.3 |

**What's settled so far**

| Question | Answer | Runs |
|---|---|---|
| Strata flags (`--adapt-async`, `--pipeline-windows 2`, `--prefill auto:32768`) | no gain; 32K prefill −22% prompt at 16K | 10-26 arms |
| Power cap 250 → 275 W | +4.6% prompt at 16K, decode unchanged; **275 W kept** | 10-27 power cap |
| IQ3_S vs UD-Q4_K_XL | UD-Q4_K_XL −37–51% prompt, −40% decode (fewer experts fit in VRAM) | 10-27 quant |
| RAM 4800 → 5600 MT/s | +0.5% prompt (UD-Q4_K_XL); IQ3_S same as 10-27 within noise | 10-30 |
| vCPU count / SMT (8–24 vCPUs) | no difference; GPU expert cache does the work; **24 kept** | 10-30 layout |
| Flash-Next UD-Q6_K_XL / Q8_0 | not tested: need ~118 / ~136 GB RAM for the experts (guest has 109 GiB); yardstick only +1.5 pts over Q4 | Strata docs |
| Second slot (`"parallel": 2`) | single requests −6–10% prompt, −4–19% decode; 4 at once: median first token 6.4 → 3.6 s but each stream half speed, same round time. **On-demand config only** (`strata-iq3_s-par2.json`) | 10-30 parallel |
| VM 200 RAM 112 → 96 GB | no change; **96 GB kept** (frees ~16 GB for LXCs) | 10-30 96 GB |
| Qwen3.6-35B-A3B Q6 / Q8 | slower than Flash-Next Q4 at 16K (prompt −57–63%, decode ~−50%): one GPU, ~2/3 of experts on CPU, no drafts when sampling; **IQ3_S back as active** | 10-30 Qwen3.6 |

Quality runs ([husky-bench](../husky-bench/PLAN.md), judged by eye, no score): IQ3_S at 275 W medium and
high effort, UD-Q4_K_XL medium and high effort; folders under `husky-bench/` named
`<model_name>_<cap>_<effort>`.

## Live snapshots (passive, safe while working)

`./benchmarks/snapshot.sh <label>` reads Strata's `/metrics` and `/v1/status` and writes
`live/<UTC time>-<label>/` with the raw JSON and a `summary.md`. It sends no prompts, so it doesn't
load the GPUs or disturb a session. To compare two snapshots:

```sh
python3 -I benchmarks/summarize.py benchmarks/live/<new> benchmarks/live/<old>
```

Caveats: the counters cover everything since the engine started, so the mix of work changes the numbers.
The detailed per-request list only holds the last 12 requests (`/api/requests` is off in this config).
For a before/after on a tuning or quant change, snapshot just before the change, then again after a
similar stretch of use. "Prompt tok/s (all reads)" mixes cold prompts with small cached tails; the
"cold, >=4K" row only fills in when a recent request read at least 4K uncached tokens.

| Snapshot | Model | Uptime | Requests | Decode tok/s | Draft acc. | Prompt from cache | Expert cache hit |
|---|---|---:|---:|---:|---:|---:|---:|
| [`2026-10-26T2015Z-baseline-iq3_s`](live/2026-10-26T2015Z-baseline-iq3_s/summary.md) | IQ3_S, 250 W | 11.9 h | 758 | 136.8 | 75.8% | 98.0% | 99.0% |

## Standard benchmark (needs an idle server)

`strata.py bench run --url http://127.0.0.1:8080` on the guest runs Strata's fixed protocol
(`docs/BENCHMARK_PROTOCOL.md` in the Strata repo, 22 requests, ~6 min for UD-Q4_K_XL). This is the
comparable number for tuning and quant changes. **Only run it when nothing else is using the server.**
Results land in `/var/lib/strata/Strata/bench/results/<date>-standard-rtx-3090-<id>/`; copy the folder to
[`standard/`](standard/), add a row to the quick lookup above and a section to
[standard/README.md](standard/README.md).

## Baseline

`live/2026-10-26T2015Z-baseline-iq3_s/`: IQ3_S, engine 0.1.51 at `4b9e05a2`, 250 W cap, gpu-unlock,
settings as in `strata/strata-iq3_s.json`. 758 requests over 11.9 h of pi use: decode 136.8 tok/s,
draft acceptance 75.8%, 98% of prompt tokens served from cache, expert cache hit ~99%.
