# Strata configurations

One file per configuration: the run config `setup.sh` wrote on the guest
(`/var/lib/strata/Strata/strata-<model>.json`), with the API key replaced by a placeholder. The guest keeps
every config it has run; the service starts whichever one `strataConfig` names in
[`nixos/configuration.nix`](../nixos/configuration.nix).

**Active:** `strata-unsloth-ud-q4_k_xl.json` (since 2026-10-27, under test)

| Config | Model / quant | Experts in RAM | Status | Benchmarks |
|---|---|---|---|---|
| [`strata-iq3_s.json`](strata-iq3_s.json) | Qwen3.8-Flash-Next, ISTA-DASLab GSQ-RCO IQ3_S | 47 GB arena + 29 GB PLE table | active 2026-10-26 → 10-27, the fast one | [standard](../benchmarks/standard/README.md), husky-bench `*iq3_s*` |
| [`strata-unsloth-ud-q4_k_xl.json`](strata-unsloth-ud-q4_k_xl.json) | Qwen3.8-Flash-Next, Unsloth UD-Q4_K_XL (pinned rev `38bb39e`), env `STRATA_HC_Q8=1`, `STRATA_ROUTE_TAIL_SKIP=0` | all 77 GB (setup's estimate) + 29 GB PLE table | active since 2026-10-27, testing: −37–51% prompt, −40% decode vs IQ3_S | [standard](../benchmarks/standard/README.md#quant-iq3_s-vs-ud-q4_k_xl) |

## Switching

1. Set `strataConfig` in `nixos/configuration.nix`, copy it to `/etc/nixos/`, run
   `sudo nixos-rebuild switch` (restarts `strata`; load takes ~2 min, watch `journalctl -u strata -f`).
2. Add the config's `model_name` to pi's [`models.json`](../pi/models.json) if it's new; the API serves
   only the loaded model.
3. Update **Active** above, the status column, and `docs/changelog.md`.

## Adding a configuration

Run `setup.sh` with `--no-start` (see [docs/strata.md](../docs/strata.md#rebuild)); it writes
`strata-<model>.json` and `run-<model>.sh` next to the existing ones without touching them. Copy the
JSON here, replace `api_key` with `<API_KEY: see /var/lib/strata/api-key>`, and add a row.

Name benchmark runs after the config so results stay attributable: husky-bench folders as
`<model_name>_<power cap>_<effort>`, standard runs with the config in the README table.
