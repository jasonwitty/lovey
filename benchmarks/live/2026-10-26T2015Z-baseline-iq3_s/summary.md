# Strata live snapshot, 2026-10-26 20:15 UTC

Model `qwen3.8-flash-next-iq3_s`, engine 0.1.51. Passive counters from normal use, not a benchmark: mixed workloads, so compare like with like.

| Metric | Value |
|---|---:|
| Uptime (h) | 11.9 |
| Requests | 758 |
| Decode tok/s (all output) | 136.8 |
| Prompt tok/s (all reads) | 1,349.8 |
| Prompt tok/s (cold, >=4K, recent) | - |
| Draft acceptance % | 75.8 |
| Prompt tokens from cache % | 98.0 |
| Expert cache hit % (recent) | 99.0 |
| Experts over PCIe % (recent) | 0.1 |
| Output tokens | 1,125,514 |
| Prompt tokens read | 1,016,042 |

## Recent requests

| Prompt | Reused | Read | Prompt tok/s | Output | Decode tok/s | Draft acc % | Hit % | Finish |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 58,142 | 57,189 | 953 | 659.5 | 333 | 133.2 | 68.5 | 99.6 | stop |
| 56,910 | 56,644 | 266 | 382.6 | 279 | 112.2 | 56.2 | 99.5 | stop |
| 56,145 | 55,930 | 215 | 374.4 | 498 | 110.9 | 57.1 | 99.5 | stop |
| 55,813 | 55,789 | 24 | 193.1 | 115 | 137.3 | 77.8 | 99.2 | stop |
| 55,202 | 54,807 | 395 | 490.1 | 585 | 137.9 | 75.4 | 98.8 | stop |
| 54,511 | 54,478 | 33 | 190.4 | 294 | 117.7 | 62.9 | 99.1 | stop |
| 54,361 | 54,326 | 35 | 204.8 | 116 | 125.2 | 70.3 | 99.4 | stop |
| 53,592 | 53,146 | 446 | 631.4 | 733 | 134.1 | 70.0 | 99.0 | stop |
| 53,041 | 52,819 | 222 | 451.9 | 106 | 146.7 | 75.7 | 97.2 | stop |
| 52,684 | 52,479 | 205 | 344.4 | 135 | 132.2 | 75.7 | 98.9 | stop |
| 50,103 | 50,086 | 17 | 184.4 | 2,376 | 128.7 | 68.3 | 99.2 | stop |
| 48,862 | 48,273 | 589 | 667.1 | 1,225 | 130.1 | 70.9 | 98.9 | stop |

## Engine settings

| Setting | Value |
|---|---|
| `version` | 0.1.51 |
| `max_context` | 131072 |
| `kv` | int8 |
| `kv_resident` | 32768 |
| `expert_slots` | 17889 |
| `expert_slots_primary` | 9508 |
| `expert_cache_mib` | 34724 |
| `expert_cache_primary_mib` | 17542 |
| `arena_mib` | 47962 |
| `spec` | 6 |
| `mtp_max` | 4 |
| `spec_min_p` | 0.50 |
| `drafting` | mtp |
| `prefill_cap` | 8192 |
| `prefill_stages` | 2 |
| `prefill_pipe` | 0 |
| `pcie_frac` | 0.34 |
| `conversation_cache_mib` | 8192 |
| `vram_free_mib` | 455 |

## Hardware at snapshot

- GPU0: 54°C, 115 W, 23.7/24.0 GiB, util 0%
- GPU1: 59°C, 113 W, 23.8/24.0 GiB, util 0%
- Guest RAM: 77.3/110.0 GiB
