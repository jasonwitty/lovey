# Standard benchmark runs

Strata's `standard-v1` suite (`strata.py bench run`, protocol `strata-qwen38-thinking-v1-draft.1`): 3×
short / 4K / 16K prompts with a 512-token cap at the Qwen model-card sampling (temperature 1.0, thinking
on, effort xhigh), then 12 sanity cases (instruction, retrieval, tool calls). Each folder is the runner's
own output: `README.md` (its report), `results.json`, `config.json`, `outputs.jsonl`, `provenance/`.

Engine 0.1.51 at `4b9e05a2`, gpu-unlock, idle server, run from the guest over loopback. Tuning arms and
the power-cap runs use IQ3_S ([`strata-iq3_s.json`](../../strata/strata-iq3_s.json)); the quant comparison
at the end says which config each run used.

## Tuning arms

Each arm = the setup config ([`strata/strata-iq3_s.json`](../../strata/strata-iq3_s.json)) plus one
change, a fresh engine restart, then the suite. Median of 3; decode and prompt are the engine's timings.

| Arm | Folder | Prompt 4K tok/s | Prompt 16K tok/s | TTFT 16K | Decode short | Decode 4K | Decode 16K |
|---|---|---:|---:|---:|---:|---:|---:|
| Warm baseline (15 h uptime, + concurrency stage) | `0f07e24d` | 1,776 | 2,938 | 5.61 s | 130.7 | 123.2 | 124.5 |
| **Restart baseline** | `87dfe6da` | **1,712** | **2,881** | **5.71 s** | **122.5** | **110.1** | **116.6** |
| `--adapt-async 1` | `1ecae1bc` | 1,712 | 2,870 | 5.73 s | 125.1 | 115.0 | 108.6 |
| `--pipeline-windows 2` | `5f934909` | 1,705 | 2,878 | 5.71 s | 110.0 | 104.2 | 102.7 |
| `--prefill auto:32768` | `92972582` | 1,702 | **2,239** | **7.35 s** | 122.7 | 111.6 | 105.9 |
| all three | `53bbc5d8` | 1,699 | 2,243 | 7.34 s | 121.1 | 121.7 | 113.4 |

All 12 sanity checks passed in every arm. The arms report "nonconforming" only because they used
`--skip-model-hash` and `--track custom`. GPU temps peaked at 56 / 64°C (GPU1 ~230 W).

Four requests at once (warm baseline, server capacity 1): 115.5 / 126.5 / 126.2 tok/s total per round,
so concurrent clients just queue.

## Conclusions

- **Keep the setup defaults.** None of the three flags helped on this machine.
- `--prefill auto:32768` is clearly worse at 16K: −22% prompt speed, +1.6 s to first token. Strata's
  docs say chunks above 8192 aren't bit-exact on CUDA anyway. The gains reported elsewhere were at 74K
  prompts on AMD; very long prompts were not tested here.
- `--pipeline-windows 2` left prompt speed unchanged and cost decode speed (−10% short, −12% at 16K). The
  community 2×3090 report's +17% prefill did not reproduce (their cards were x16 + x4; ours are x8 + x8).
- `--adapt-async 1` is within noise.
- **Noise:** decode varies 94–135 tok/s *within* an arm (sampling at temperature 1.0 changes how many
  draft tokens are accepted), so decode differences under ~10% between single runs aren't meaningful.
  Prompt speed is tight (±2%) and is the reliable comparison.
- Prompt speed is already above the community 2×3090 report (1,798 tok/s at 19.9K). The 915 tok/s in
  the earlier notes was a first cold prompt right after load, not a steady-state number.

## Power cap: 250 W vs 275 W

2026-10-27, setup defaults, **case closed**, caps set with `nvidia-smi -pl` at runtime. Runs alternated
250 / 275 / 250 / 275, each after a fresh restart. GPU temp, power, SM clock and throttle reasons were
sampled every 2 s.

| Cap | Folder | Prompt 4K tok/s | Prompt 16K tok/s | TTFT 16K | Decode short | Decode 4K | Decode 16K |
|---|---|---:|---:|---:|---:|---:|---:|
| 250 W | `6a05efdc` | 1,719 | 2,897 | 5.69 s | 122.9 | 112.9 | 108.2 |
| 275 W | `5c64d992` | 1,742 | 3,030 | 5.44 s | 125.3 | 115.3 | 116.1 |
| 250 W | `ae1396b5` | 1,712 | 2,887 | 5.71 s | 116.3 | 122.1 | 106.8 |
| 275 W | `16ea71d0` | 1,743 | 3,016 | 5.46 s | 114.2 | 111.6 | 111.0 |

While busy (samples above 150 W):

| Cap | GPU | Peak temp | Mean / peak W | Mean SM MHz | Power-throttled |
|---|---|---:|---:|---:|---:|
| 250 W | 0 | 51°C | 220 / 250 | 1,858 | 62 of 80 samples |
| 250 W | 1 | 59°C | 223 / 249 | 1,807 | 82 of 86 |
| 275 W | 0 | 53°C | 228 / 273 | 1,867 | 45 of 78 |
| 275 W | 1 | 63°C | 239 / 272 | 1,839 | 80 of 87 |

- **275 W: +4.6% prompt speed at 16K** (2,892 → 3,023 tok/s, −0.25 s to first token), +1.6% at 4K. Both
  repeats agree to within 0.5%, so this is real and not noise.
- Decode is unchanged within noise; decode isn't power-bound.
- Cost: +2–4°C peak and +8–16 W mean per card while busy. All 12 sanity checks passed in every run.
- GPU1 still hits its power limit most of the time at 275 W, so a higher cap would probably buy a
  little more prompt speed.

## Quant: IQ3_S vs UD-Q4_K_XL

2026-10-27, 275 W, case closed, setup defaults for each quant
([`strata-iq3_s.json`](../../strata/strata-iq3_s.json),
[`strata-unsloth-ud-q4_k_xl.json`](../../strata/strata-unsloth-ud-q4_k_xl.json)), fresh restart before each
run. IQ3_S rows are the two 275 W runs from the power-cap test.

| Quant | Folder | Prompt 4K tok/s | Prompt 16K tok/s | TTFT 16K | Decode short | Decode 4K | Decode 16K |
|---|---|---:|---:|---:|---:|---:|---:|
| IQ3_S | `5c64d992` | 1,742 | 3,030 | 5.44 s | 125.3 | 115.3 | 116.1 |
| IQ3_S | `16ea71d0` | 1,743 | 3,016 | 5.46 s | 114.2 | 111.6 | 111.0 |
| UD-Q4_K_XL | `58540dcc` | 846 | 1,918 | 8.57 s | 66.9 | 69.7 | 67.8 |
| UD-Q4_K_XL | `3eb539d8` | 847 | 1,918 | 8.57 s | 65.7 | 68.9 | 76.3 |

- **UD-Q4_K_XL is much slower:** prompt −51% at 4K and −37% at 16K (+3.1 s to first token at 16K),
  decode −40% (~66–76 vs ~111–125 tok/s). Both repeats agree to within 0.2% on prompt speed.
- Why: its experts are 71.7 GiB vs 47 GiB, so only 5,328 fit in VRAM (15.6 GiB) vs 9,508 for IQ3_S, and
  every miss moves more bytes. Load took 2 min 22 s; 82 GB of the guest's RAM in use, 27 GB available.
- The GPUs work less hard: mean 211–227 W while busy (IQ3_S 228–239 W), peaks 54 / 63°C.
- All 12 sanity checks passed in both runs. Quality differences these checks can't see are left to
  husky-bench; Strata's yardstick puts UD-Q4_K_XL at 93.1% same-top-token as Q8_0 vs 87.7% for IQ3_S.

## vCPU layout (2026-10-30)

UD-Q4_K_XL ([`strata-unsloth-ud-q4_k_xl.json`](../../strata/strata-unsloth-ud-q4_k_xl.json)), 275 W,
**RAM now at 5600 MT/s** (was 4800 for every run above). Each arm: `cores`/`affinity` set on VM 200,
VM stopped and started, the boot-time engine load, then the suite (a1 used a plain service restart).
Strata sizes its pool itself: one worker per vCPU except the host thread's and, from 20 up, one spare.

| Arm | `cores` / `affinity` (host threads) | Pool | Folder | Prompt 4K | Prompt 16K | TTFT 16K | Decode short | Decode 4K | Decode 16K |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| a1 | 20 / `0-19` (8P + HT, 4E) | 18 + host | `c5235db6` | 851 | 1,928 | 8.53 s | 72.6 | 73.0 | 76.5 |
| b1 | **24 / `0-23` (8P + HT, 8E)** | 22 + host | `671ef3cb` | 852 | 1,929 | 8.52 s | 72.3 | 79.0 | 77.2 |
| c1 | 16 / `0,2,…,14,16-23` (8P one thread each, 8E) | 15 + host | `1cf8a14a` | 849 | 1,929 | 8.53 s | 75.1 | 74.2 | 80.9 |
| d1 | 8 / `0,2,…,14` (8P one thread each) | 7 + host | `d0ca7f08` | 849 | 1,928 | 8.53 s | 67.5 | 73.5 | 72.3 |
| 10-27, 16 vCPU `0-15`, 4800 MT/s | | 15 + host | `3eb539d8` | 847 | 1,918 | 8.57 s | 65.7 | 68.9 | 76.3 |

All 12 sanity checks passed in every arm. Peak GPU temps 51–58 / 59–67°C.

- **The CPU is not the bottleneck.** Prompt speed is identical (±0.2%) from 8 to 24 vCPUs, with or
  without hyperthread siblings, and decode differences are inside the ~10% sampling noise (d1 may be a
  few % lower). 5600 vs 4800 MT/s RAM moved prompt speed by +0.5%.
- Why: during decode 85–95% of the routed experts hit the GPUs' expert cache and 1–4% are copied over
  PCIe, so the CPU pool computes only the few % left. Every pool worker shows the same ~45% busy on any
  layout: they spin-wait for the GPUs. Prefill runs on the GPUs.
- **Kept 24 / `0-23`.** It costs nothing in speed; c1 (16, no SMT sharing) would be equally fast and leave
  16 host threads free if the planned LXCs need more CPU.
- Speed for this quant is set by VRAM (how many experts fit in the cache) and the GPUs, not the host.

## Qwen3.6-35B-A3B Q6 / Q8 (2026-10-30)

A different, smaller model (35B, 3B active, 256 experts, same tokenizer) on Strata's own Qwen3.6 engine
path, setup defaults ([`strata-qwen36-ud-q6_k_xl.json`](../../strata/strata-qwen36-ud-q6_k_xl.json),
[`strata-qwen36-q8_0.json`](../../strata/strata-qwen36-q8_0.json)): 64K context, vision on the GPU, MTP 2,
**one GPU** (Strata runs Qwen3.6 on a single card so far; setup picked GPU 1). 275 W, 5600 MT/s, 24 vCPU.
Compared with Flash-Next UD-Q4_K_XL on the same day (a1).

| Model | Folder | Experts in VRAM | Prompt 4K | Prompt 16K | TTFT 16K | Decode short | Decode 4K | Decode 16K | Sanity |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| Flash-Next UD-Q4_K_XL (a1) | `c5235db6` | cache, 85–95% hit | 851 | 1,928 | 8.53 s | 72.6 | 73.0 | 76.5 | 12/12 |
| Qwen3.6 UD-Q6_K_XL | `6482c441` | 90 of 256 per layer (9.9 GiB) | 807 | 834 | 19.62 s | 57.2 | 54.2 | 36.7 | 12/12 |
| Qwen3.6 Q8_0 | `2b4a2a0b` | 77 of 256 per layer (9.8 GiB) | 691 | 715 | 22.86 s | 68.9 | 62.7 | 40.5 | 11/12 |

- **Slower than Flash-Next Q4 everywhere,** worst on long prompts: prompt at 16K −57% (Q6) / −63% (Q8),
  decode at 16K about half. Decode also falls with context (57 → 37 tok/s from short to 16K on Q6).
- Why: one 3090 holds only ~12 GiB for experts after the 4.4 GiB dense weights, the 64K fp32 KV cache and
  the vision encoder, so about 2/3 of the experts run on the CPU (23 threads, ~34–55% busy). The second
  GPU idles.
- **No speculative decoding here:** Qwen3.6's MTP drafts only on greedy requests; at the protocol's
  temperature 1.0 every request logged "drafts accepted 0 of 0". Flash-Next drafts while sampling.
- Q8_0 decodes faster than Q6 (Strata's CPU kernels for Q8_0 are faster than for Q6_K), prompts slower.
- **Q8_0 R4 failed on an engine crash,** not a wrong answer: `cudaMemcpyAsync ... an illegal memory access
  was encountered (src/qwen35/q36_engine.cu:2287)` during the 16K retrieval decode; the watchdog killed and
  restarted the engine after 90 s. Worth reporting upstream if Qwen3.6 is used.
- Untested levers: `--vision cpu` and a 32K context would free ~3 GB of VRAM for ~25 more experts per
  layer; llama.cpp can split Q8_0 across both cards entirely in VRAM, but that's another server.
- Quality not judged yet (husky-bench). Flash-Next Q6/Q8 were not tried: their experts need ~118 / ~136 GB
  of RAM ([docs/MODELS.md](https://github.com/Niko1221/Strata/blob/main/docs/MODELS.md) in Strata), more than
  the guest's 109 GiB.

## IQ3_S again (2026-10-30)

Back on [`strata-iq3_s.json`](../../strata/strata-iq3_s.json) after the Qwen3.6 tests: 275 W, 5600 MT/s,
24 vCPU. `848332f9`: prompt 1,752 / 3,022 tok/s at 4K / 16K, TTFT 16K 5.44 s, decode 122.2 / 112.2 / 112.9,
12/12 sanity checks, expert cache 98–99% hit. Same as the 275 W runs of 10-27 (`5c64d992`, `16ea71d0`)
within noise: the faster RAM and the new vCPU layout change nothing for IQ3_S either. pi from the
workstation answers (`pi -p`: "lovey OK, qwen3.8-flash-next-iq3_s").

## VM 200 at 96 GB (2026-10-30)

After `qm set 200 --memory 98304` (was 112 GB), fresh VM boot, IQ3_S. `d1e7da0c`: prompt 1,747 / 3,009 tok/s,
TTFT 16K 5.46 s, decode 123.9 / 108.0 / 108.0, 12/12. Same as `848332f9` at 112 GB within noise; the guest
had 36 GB available during the run.

## Second slot: `"parallel": 2` (2026-10-30)

For rare overlap (a coding task running while someone asks a question), not as the default. Both runs add
Strata's optional concurrency stage (`--optional-concurrency`: four short requests released together, 3
rounds). Fresh load each, 96 GB, 275 W.

| | 1 slot `c50d3b1f` | 2 slots `1bce6145` | Change |
|---|---:|---:|---:|
| Prompt 4K / 16K (tok/s) | 1,785 / 3,062 | 1,613 / 2,893 | −10% / −6% |
| TTFT 16K | 5.37 s | 5.69 s | +6% |
| Decode short / 4K / 16K | 125.0 / 114.2 / 109.7 | 101.7 / 103.0 / 105.3 | −19% / −10% / −4% |
| 4 at once: first token, median (max) | 6.4 s (14.1 s) | 3.6 s (13.2 s) | waits less |
| 4 at once: decode per stream | 122.6 | 57.6 | half |
| 4 at once: round time | 15.5–17.7 s | 16.2–22.1 s | no gain |

A second slot costs speed on every request and adds no throughput; what it buys is that a second request
starts at once instead of waiting for the first to finish (which matters more for a long coding turn than
for these short bursts). Kept as an on-demand config: switch `strataConfig` to
`strata-iq3_s-par2.json` when it's needed. 12/12 sanity checks in both.

## Not tried yet

- Huge pages for the expert arena: the engine logs `MAP_HUGETLB unavailable (needed 23983 2 MiB pages,
  vm.nr_hugepages=0)`. That would mean reserving ~47 GB of huge pages in the guest (a NixOS change and a
  reboot).
- Power cap above 275 W (300–350 W). gpu-unlock GEMM was +40% at 350 W, but 275 W gave only +4.6% prompt speed.
- Other quants: UD-IQ4_XS (barely better than IQ3_S on Strata's yardstick), IQ3_XXS / IQ2_XS (smaller,
  faster, worse).
