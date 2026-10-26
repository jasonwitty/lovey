# Benchmarks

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

## Standard benchmark (needs an idle server)

`strata.py bench run --url http://127.0.0.1:8080` on the guest runs Strata's fixed protocol
(`docs/BENCHMARK_PROTOCOL.md` in the Strata repo, 21 requests, ~2–4 min). This is the comparable
number for tuning and quant changes. **Only run it when nothing else is using the server.** Not run yet.

## Baseline

`live/2026-10-26T2015Z-baseline-iq3_s/`: IQ3_S, engine 0.1.51 at `4b9e05a2`, 250 W cap, gpu-unlock,
settings as in `strata/strata-iq3_s.json`. 758 requests over 11.9 h of pi use: decode 136.8 tok/s,
draft acceptance 75.8%, 98% of prompt tokens served from cache, expert cache hit ~99%.
