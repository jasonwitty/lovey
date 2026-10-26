"""Summarize a Strata live snapshot (metrics.json + status.json) as Markdown.

Usage: python3 summarize.py <snapshot dir> [<older snapshot dir>]   (second dir adds a comparison column)
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ENGINE_KEYS = ["version", "max_context", "kv", "kv_resident", "expert_slots", "expert_slots_primary",
               "expert_cache_mib", "expert_cache_primary_mib", "arena_mib", "spec", "mtp_max", "spec_min_p",
               "drafting", "prefill_cap", "prefill_stages", "prefill_pipe", "pcie_frac", "conversation_cache_mib",
               "vram_free_mib"]


def load(d):
    d = Path(d)
    return json.loads((d / "metrics.json").read_text()), json.loads((d / "status.json").read_text())


def stats(m):
    t = m["totals"]
    read = t["prompt_tokens"] - t["reused"]
    out = {
        "uptime_h": (m["time"] - t["since"]) / 3600,
        "requests": t["requests"],
        "decode_tok_s": t["output_tokens"] / (t["decode_ms"] / 1000) if t["decode_ms"] else None,
        "prompt_read_tok_s": read / (t["prompt_ms"] / 1000) if t["prompt_ms"] else None,
        "draft_accept_pct": 100 * t["drafts_accepted"] / t["drafts_offered"] if t["drafts_offered"] else None,
        "prompt_reuse_pct": 100 * t["reused"] / t["prompt_tokens"] if t["prompt_tokens"] else None,
        "output_tokens": t["output_tokens"],
        "prompt_tokens_read": read,
    }
    # Cold prompts (little reuse, >= 4K read) show real prefill speed; the totals mix in tiny cached tails.
    cold = [r for r in m["requests"] if r["prompt_read"] >= 4096 and r["prompt_ms"]]
    if cold:
        out["cold_prefill_tok_s"] = sum(r["prompt_read"] for r in cold) / (sum(r["prompt_ms"] for r in cold) / 1000)
    recent = [r for r in m["requests"] if r["output_tokens"] >= 100]
    if recent:
        out["recent_hit_rate_pct"] = 100 * sum(r["hit_rate"] for r in recent) / len(recent)
        out["recent_pcie_share_pct"] = 100 * sum(r["pcie_share"] for r in recent) / len(recent)
    return out


def fmt(v):
    if v is None:
        return "-"
    if isinstance(v, float):
        return f"{v:,.1f}"
    return f"{v:,}"


def main():
    m, s = load(sys.argv[1])
    old = load(sys.argv[2]) if len(sys.argv) > 2 else None
    cur = stats(m)
    prev = stats(old[0]) if old else {}
    when = datetime.fromtimestamp(m["time"], timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    print(f"# Strata live snapshot, {when}\n")
    print(f"Model `{s['model']}`, engine {s['engine']}. Passive counters from normal use, not a benchmark:"
          " mixed workloads, so compare like with like.\n")
    head = "| Metric | Value |" + (" Before |" if old else "")
    print(head + "\n|---|---:|" + ("---:|" if old else ""))
    labels = {
        "uptime_h": "Uptime (h)", "requests": "Requests", "decode_tok_s": "Decode tok/s (all output)",
        "prompt_read_tok_s": "Prompt tok/s (all reads)", "cold_prefill_tok_s": "Prompt tok/s (cold, >=4K, recent)",
        "draft_accept_pct": "Draft acceptance %", "prompt_reuse_pct": "Prompt tokens from cache %",
        "recent_hit_rate_pct": "Expert cache hit % (recent)", "recent_pcie_share_pct": "Experts over PCIe % (recent)",
        "output_tokens": "Output tokens", "prompt_tokens_read": "Prompt tokens read",
    }
    for k, label in labels.items():
        print(f"| {label} | {fmt(cur.get(k))} |" + (f" {fmt(prev.get(k))} |" if old else ""))

    print("\n## Recent requests\n")
    print("| Prompt | Reused | Read | Prompt tok/s | Output | Decode tok/s | Draft acc % | Hit % | Finish |")
    print("|---:|---:|---:|---:|---:|---:|---:|---:|---|")
    for r in m["requests"]:
        ptps = r["prompt_read"] / (r["prompt_ms"] / 1000) if r["prompt_ms"] else None
        acc = 100 * r["drafts_accepted"] / r["drafts_offered"] if r["drafts_offered"] else None
        print(f"| {fmt(r['prompt_tokens'])} | {fmt(r['reused'])} | {fmt(r['prompt_read'])} | {fmt(ptps)} "
              f"| {fmt(r['output_tokens'])} | {fmt(r['decode_tok_s'])} | {fmt(acc)} | {fmt(100 * r['hit_rate'])} "
              f"| {r['finish']} |")

    e = m["engine"]
    print("\n## Engine settings\n")
    print("| Setting | Value |\n|---|---|")
    for k in ENGINE_KEYS:
        if k in e:
            print(f"| `{k}` | {e[k]} |")
    g = m["hardware"]["gpus"]
    print("\n## Hardware at snapshot\n")
    for x in g:
        print(f"- GPU{x['index']}: {x['temp']}°C, {x['power']:.0f} W, "
              f"{x['mem_used'] / 2**30:.1f}/{x['mem_total'] / 2**30:.1f} GiB, util {x['util']}%")
    print(f"- Guest RAM: {s['machine']['ram']['used_gib']}/{s['machine']['ram']['total_gib']} GiB")


if __name__ == "__main__":
    main()
