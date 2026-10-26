#!/bin/sh
# Passive snapshot of Strata's live counters: GETs /metrics and /v1/status only, sends no prompts,
# so it is safe to run while the server is in use. Writes benchmarks/live/<UTC time>-<label>/.
# Usage: benchmarks/snapshot.sh [label]        (run from the workstation; needs ssh to llm-nixos)
set -eu
host=${STRATA_HOST:-jason@192.168.1.67}
label=${1:-snapshot}
dir="$(dirname "$0")/live/$(date -u +%Y-%m-%dT%H%MZ)-$label"
mkdir -p "$dir"
for ep in metrics v1/status; do
  ssh "$host" 'curl -sf -H "Authorization: Bearer $(sudo cat /var/lib/strata/api-key)" http://127.0.0.1:8080/'"$ep" \
    > "$dir/$(basename "$ep").json"
done
python3 -I "$(dirname "$0")/summarize.py" "$dir" > "$dir/summary.md"
cat "$dir/summary.md"
