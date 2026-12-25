# lovey

<a href="https://gt.wittyoneoff.com/jason/lovey-webui"><img src="https://gt.wittyoneoff.com/jason/lovey-webui/raw/branch/main/static/lovey.svg" width="140" align="right" alt="Lovey, the unicorn-cat"></a>

lovey is my inference server running 2× RTX 3090s. This repo stores and documents its configuration,
models and benchmarks, and holds everything needed to rebuild the current setup from bare metal.

> Named for Lovey (Lovelace), the AI who looks after the *Wayfarer* and its crew in Becky Chambers'
> *The Long Way to a Small, Angry Planet*: she keeps the ship humming, knows where everyone is, and is
> glad you're home. This Lovey lives in a rack instead of a tunneling ship and is part unicorn-cat, but
> the job description is the same.

**Current state (2026-10-31):** Proxmox host → one NixOS VM with both GPUs passed through → Strata
serving Qwen3.8-Flash-Next IQ3_S on an OpenAI/Anthropic-compatible API, used from
[pi](https://pi.dev) and Zed on my workstation and from Open WebUI for the household (themed as
[lovey-webui](https://gt.wittyoneoff.com/jason/lovey-webui), with Lovey the unicorn-cat as its persona), with web search, a
sandboxed shell, document reading and voice in their own LXCs, and page scraping through a headless browser
([docs/services.md](docs/services.md)).

```mermaid
%%{init: {"themeVariables": {"fontSize": "11px"}, "flowchart": {"nodeSpacing": 25, "rankSpacing": 35, "padding": 6}}}%%
flowchart TB
  cc["Claude Code<br/>local-worker"] -->|"pi -p"| pi["pi 1.4"]
  zed["Zed"]
  browsers["Browsers<br/>~5 accounts"]

  subgraph lovey["lovey .53 · Proxmox VE 9.2 · i9-14900KS · 128 GB"]
    owui["CT 218 Open WebUI<br/>+ Lovey · .60"]
    strata["VM 200 llm-nixos .67<br/>Strata :8080 · 1 slot<br/>Qwen3.8-Flash-Next IQ3_S"]
    gpus["2× RTX 3090<br/>VFIO, 275 W"]
    dmcp["CT 212<br/>degoog-mcp · .62"]
    sandbox["CT 215<br/>sandbox · .65"]
    tika["CT 214<br/>Tika · .64"]
    kokoro["CT 213<br/>Kokoro · .63"]
    degoog["CT 211<br/>degoog · .61"]
    flare["CT 217<br/>FlareSolverr · .68"]
    egress["CT 216<br/>egress · .66"]
    models[("/mnt/models<br/>NVMe")]
  end

  internet(("Internet"))
  pkgs(("Debian, PyPI,<br/>npm, crates"))

  pi --> strata
  zed --> strata
  pi --> dmcp
  zed --> dmcp
  browsers --> owui
  owui -->|"chat"| strata
  owui -->|"web"| dmcp
  owui -->|"shell"| sandbox
  owui -->|"docs"| tika
  owui -->|"voice"| kokoro
  models -->|"virtiofs"| strata
  strata --- gpus
  dmcp --> degoog
  dmcp -->|"scrape"| flare
  degoog --> internet
  flare --> internet
  sandbox -->|"only way out"| egress
  egress -->|"allowlist"| pkgs
```

## Hardware

| Part | Detail |
|---|---|
| Board | ASUS ROG Maximus Z790 Hero |
| CPU | Intel i9-14900KS, microcode 0x133, 200 W PL1 / 253 W PL2, Intel default profile |
| RAM | 4× 32 GB = 128 GB DDR5 (G.Skill F5-6000J3636F32G), **run at 5600 MT/s** since 2026-10-29 (BIOS settings still to be documented) |
| GPUs | 2× Zotac RTX 3090 24 GB at `01:00` and `02:00`, PCIe 4.0 x8 each, no NVLink |
| Boot disk | 250 GB SATA SSD (`sda`): Proxmox only |
| Data disk | MSI M470 2 TB NVMe, 4K LBA: model store + VM disks |
| Case | Sliger CX4200a (4U); 3D-printed fan brackets: rear exhaust (by 3B, CC0) and our over-PCIe fan bracket, in [3d-print/](3d-print/README.md) |
| Cooling | Liquid: radiator fans on nct6798 fan2–5 (driven by `lovey-fans`), pump on fan7, no coolant sensor |
| NIC | **10G:** Intel 82599 SFP+ card (`nic2`, PCIe 2.0 x4), 3 m passive [DAC](https://www.amazon.com/dp/B097DJHJ26) to USW-Aggregation port 5. **Backup:** onboard Intel I226-V (`eno2`, links at 1G). Both in an active-backup bond (`bond0`, 10G primary) under `vmbr0`, since 10-31 ([docs/proxmox-host.md](docs/proxmox-host.md#network)) |

### Photos

| | |
|---|---|
| <img src="docs/photos/rack-closed.jpg" width="400" alt="The rack, door closed"> | <img src="docs/photos/rack-open.jpg" width="400" alt="The rack, door open"> |
| The rack; lovey is the case with the hex-mesh front | Door open |
| <img src="docs/photos/gpus-from-above.jpg" width="400" alt="The two RTX 3090s from above"> | <img src="docs/photos/ram-cpu-block-psu.jpg" width="400" alt="RAM, CPU water block and PSU"> |
| The two 3090s from above, between the coolant hoses | RAM, the CPU water block and the 1200 W PSU |
| <img src="docs/photos/case-from-above.jpg" width="400" alt="The whole case from above"> | <img src="docs/photos/gpu-and-cpu-block.jpg" width="400" alt="A 3090, the RAM and the CPU block"> |
| The whole case from above: PSU, CPU block, RAM, pump/reservoir and radiators | A 3090, the RAM and the CPU block |

## Software stack

| Layer | What | Docs |
|---|---|---|
| Host | Proxmox VE 9.2.21, kernel 7.0.14-pve, pve-no-subscription repos | [docs/proxmox-host.md](docs/proxmox-host.md) |
| VM 200 | `llm-nixos`: NixOS 26.05, kernel 6.18, NVIDIA open 595.71, CUDA 13.2 | [docs/nixos-guest.md](docs/nixos-guest.md) |
| GPU tuning | 275 W power cap + [gpu-unlock](https://github.com/Zagitta/gpu-unlock) (full-rate FP16/BF16) | [docs/nixos-guest.md](docs/nixos-guest.md#gpu-tuning) |
| Inference | [Strata](https://github.com/Niko1221/Strata) @ `4b9e05a2`, Qwen3.8-Flash-Next IQ3_S | [docs/strata.md](docs/strata.md) |
| Clients | pi coding agent 1.4.0 (1.5 on omarchy), oh-my-pi (omp) 18.18, Zed 1.26, Claude Code `local-worker` subagent | [docs/pi-client.md](docs/pi-client.md), [docs/omp-client.md](docs/omp-client.md), [docs/services.md](docs/services.md#clients) |
| Services | Open WebUI ([lovey-webui](https://gt.wittyoneoff.com/jason/lovey-webui) image), degoog (+MCP, FlareSolverr), Kokoro TTS, Tika, sandbox + egress proxy: OCI/Debian LXCs | [docs/services.md](docs/services.md) |
| Fans | `lovey-fans.py` on the host, fed GPU temps by the guest | [docs/proxmox-host.md](docs/proxmox-host.md#fan-control) |

Current numbers (standard benchmark, idle): prompt ~1,750 tok/s at 4K and ~2,900 tok/s at 16K, decode
~110–131 tok/s, model load ~2 min. See [benchmarks/standard](benchmarks/standard/README.md).

## Handy commands

On **llm-nixos** (`ssh jason@192.168.1.67`):

| Command | What it does |
|---|---|
| `strata-slots` | how many requests Strata serves at once (1 by default) |
| `strata-slots 2` / `strata-slots 1` | a second slot on or off; restarts Strata (~2 min). Two slots cost ~5–15% per request ([why](strata/README.md)) |
| `journalctl -u strata -f` | Strata's log; `ready:` means it's serving |
| `nvidia-smi` | GPU temps, power (275 W cap), VRAM |
| `column -ts, /var/log/gpu-thermal/$(date +%F).csv \| tail` | the last few minutes of GPU temps, power, clocks, throttle reasons |

On **lovey** (`ssh root@192.168.1.53`):

| Command | What it does |
|---|---|
| `column -ts, /var/log/lovey-thermal/$(date +%F).csv \| tail` | CPU temp/watts, throttle events, board temps, fans, pumps (every 15 s) |
| `ras-mc-ctl --summary` | CPU/memory machine-check errors (should be none) |
| `ls /var/lib/systemd/pstore/` | kernel crash records from earlier boots |
| `journalctl -u lovey-fans -f` | the fan controller |
| `pct list` | the service containers (211–218, see [services.md](docs/services.md)) |
| `pct stop 215 && pct restore 215 local:backup/<file> --force && pct start 215` | roll the sandbox back (`/notes` survives); backups: `pvesm list local --content backup` |

On the **workstation** (this repo):

| Command | What it does |
|---|---|
| `benchmarks/snapshot.sh [label]` | Strata's live counters, safe while it's in use (sends no prompts) |
| `pi mcp list` | pi's MCP servers (web search) |

## Repo layout

```
nixos/        /etc/nixos on llm-nixos (configuration.nix, gpu-unlock.nix, hardware-configuration.nix)
proxmox/      files from lovey, at their real paths (etc/..., usr/local/bin/..., root/...)
strata/       one engine config per model/quant (API key removed); README.md says which is active
pi/           ~/.pi/agent/models.json, settings.json, mcp.json and extensions/ for the client (keys removed)
omp/          ~/.omp/agent/models.yml, config.yml, mcp.json and extensions/ for oh-my-pi (keys removed)
zed/          ~/.config/zed/settings.json (Strata provider, web MCP; token removed)
degoog/       degoog-mcp's mcp.yml (scrape via FlareSolverr)
sandbox/      the sandbox's MCP server and the egress proxy's squid.conf
claude/       Claude Code subagent definitions (~/.claude/agents/)
3d-print/     printed case parts: our over-PCIe fan bracket (OpenSCAD + STL), credit for others
docs/         per-layer notes, rebuild steps, the change log and photos/
benchmarks/   live metric snapshots (passive) and later benchmark runs
```

**Secrets are not in this repo** (it is public). The Strata API key lives only in
`/var/lib/strata/api-key` and the `strata-*.json` configs on the guest; placeholders are marked `<...>`.

## Rebuild order

1. BIOS: memory at 5600 MT/s, CPU 200/253 W, VT-d on. See [proxmox-host.md](docs/proxmox-host.md#bios).
2. Proxmox host: repos, NVMe layout, VFIO, Gluster, fans. [proxmox-host.md](docs/proxmox-host.md#rebuild)
3. VM 200 from `proxmox/etc/pve/qemu-server/200.conf`, then NixOS from `nixos/`. [nixos-guest.md](docs/nixos-guest.md#rebuild)
4. Strata source build + model download. [strata.md](docs/strata.md#rebuild)
5. pi, omp and Zed on the workstation. [pi-client.md](docs/pi-client.md), [omp-client.md](docs/omp-client.md)
6. Service LXCs. [services.md](docs/services.md)

## History

Everything that went wrong and what fixed it is in [docs/changelog.md](docs/changelog.md): the Z690
memory-channel fault, the 4-DIMM instability on the Z790, and the pi auto-compaction loop.

## Next up

Plan and status: [docs/plan-next.md](docs/plan-next.md). Done on 10-30/31: Phase 0 (96 GB, `strata-slots`
toggle), Phase 1 (services), the sandbox, web search and browser scraping (Phase 2), pi and Zed (Phase 3),
and the `local-worker` subagent (Phase 4).

- **Watch the thermal logs** after the move to the rack and the 10-30 oops; retune fans if needed.
- **Reserve .60–.66 and .68** in the router.
- **lovey-webui CI** (when the theme changes or Open WebUI is updated): give
  [jason/lovey-webui](https://gt.wittyoneoff.com/jason/lovey-webui) a runner and the `REGISTRY_USERNAME`/
  `REGISTRY_PASSWORD` secrets so pushes build the image; until then build with podman
  ([services.md](docs/services.md#the-look-and-lovey-since-10-31)). Delete the stopped CT 210 once happy.
- **Tools still to add:** library docs lookup for coding, shared memory, read-only Proxmox/NixOS status.
- **Strata tuning left:** huge pages for the expert arena, a power cap above 275 W.
- **Two models, one per GPU:** a small decision/router model on one 3090 and Qwen3.6-35B (or a 27B dense
  model) on the other. Flash-Next would lose half its expert cache on one card, so benchmark the trade.
- **Qwen3.6 on Strata, if revisited:** `--vision cpu` + 32K context frees ~3 GB for ~25 more experts per
  layer; MTP drafts only at temperature 0; or llama.cpp with Q8_0 split across both cards, all in VRAM
  ([results](benchmarks/standard/README.md#qwen36-35b-a3b-q6--q8-2026-10-30)).
- **Pi Durable:** evaluate over the coming months.
