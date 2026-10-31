# lovey

lovey is my inference server running 2× RTX 3090s. This repo stores and documents its configuration,
models and benchmarks, and holds everything needed to rebuild the current setup from bare metal.

**Current state (2026-10-30):** Proxmox host → one NixOS VM with both GPUs passed through → Strata
serving Qwen3.8-Flash-Next IQ3_S on an OpenAI/Anthropic-compatible API, used from
[pi](https://pi.dev) and Zed on my workstation and from Open WebUI for the household, with web search, a
sandboxed shell, document reading and voice in their own LXCs ([docs/services.md](docs/services.md)).

```
 cosmic (workstation)              lovey  192.168.1.53  (Proxmox VE 9.2)
 ┌──────────────────┐   LAN       ┌────────────────────────────────────────────────────────┐
 │ pi, Zed          │────────────▶│ VM 200 llm-nixos  192.168.1.67  (NixOS 26.05, 96 GB)     │
 │ Claude Code      │ :8080 + key │   strata.service ── Qwen3.8-Flash-Next IQ3_S            │
 │  (local-worker)  │             │   2× RTX 3090 (VFIO), gpu-unlock, 275 W cap             │
 └──────────────────┘             │   /models ◀── virtiofs ── /mnt/models (NVMe XFS)         │
 browsers ──▶ :8080 ┐             ├────────────────────────────────────────────────────────┤
                    └────────────▶│ CT 210 Open WebUI .60 ──▶ Strata, Tika .64, Kokoro .63   │
                                  │ CT 211 degoog .61 ◀── CT 212 degoog-mcp .62 (MCP)       │
                                  │ CT 215 sandbox .65 (MCP shell) ──▶ CT 216 egress .66 ──▶ │
                                  │                         package mirrors only           │
                                  │ lovey-fans, lovey-thermal-log, rasdaemon                │
                                  └────────────────────────────────────────────────────────┘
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
| Cooling | Liquid: radiator fans on nct6798 fan2–5 (driven by `lovey-fans`), pump on fan7, no coolant sensor |
| NIC | Onboard Intel 2.5G `eno2`, bridged as `vmbr0` |

## Software stack

| Layer | What | Docs |
|---|---|---|
| Host | Proxmox VE 9.2.21, kernel 7.0.14-pve, pve-no-subscription repos | [docs/proxmox-host.md](docs/proxmox-host.md) |
| VM 200 | `llm-nixos`: NixOS 26.05, kernel 6.18, NVIDIA open 595.71, CUDA 13.2 | [docs/nixos-guest.md](docs/nixos-guest.md) |
| GPU tuning | 275 W power cap + [gpu-unlock](https://github.com/Zagitta/gpu-unlock) (full-rate FP16/BF16) | [docs/nixos-guest.md](docs/nixos-guest.md#gpu-tuning) |
| Inference | [Strata](https://github.com/Niko1221/Strata) @ `4b9e05a2`, Qwen3.8-Flash-Next IQ3_S | [docs/strata.md](docs/strata.md) |
| Clients | pi coding agent 1.4.0, Zed 1.26, Claude Code `local-worker` subagent | [docs/pi-client.md](docs/pi-client.md), [docs/services.md](docs/services.md#clients) |
| Services | Open WebUI, degoog (+MCP), Kokoro TTS, Tika, sandbox + egress proxy: OCI/Debian LXCs | [docs/services.md](docs/services.md) |
| Fans | `lovey-fans.py` on the host, fed GPU temps by the guest | [docs/proxmox-host.md](docs/proxmox-host.md#fan-control) |

Current numbers (standard benchmark, idle): prompt ~1,750 tok/s at 4K and ~2,900 tok/s at 16K, decode
~110–131 tok/s, model load ~2 min. See [benchmarks/standard](benchmarks/standard/README.md).

## Repo layout

```
nixos/        /etc/nixos on llm-nixos (configuration.nix, gpu-unlock.nix, hardware-configuration.nix)
proxmox/      files from lovey, at their real paths (etc/..., usr/local/bin/..., root/...)
strata/       one engine config per model/quant (API key removed); README.md says which is active
pi/           ~/.pi/agent/models.json, settings.json, mcp.json and extensions/ for the client (keys removed)
zed/          ~/.config/zed/settings.json (Strata provider, web MCP; token removed)
sandbox/      the sandbox's MCP server and the egress proxy's squid.conf
claude/       Claude Code subagent definitions (~/.claude/agents/)
docs/         per-layer notes, rebuild steps and the change log
benchmarks/   live metric snapshots (passive) and later benchmark runs
```

**Secrets are not in this repo** (it is public). The Strata API key lives only in
`/var/lib/strata/api-key` and the `strata-*.json` configs on the guest; placeholders are marked `<...>`.

## Rebuild order

1. BIOS: memory at 5600 MT/s, CPU 200/253 W, VT-d on. See [proxmox-host.md](docs/proxmox-host.md#bios).
2. Proxmox host: repos, NVMe layout, VFIO, Gluster, fans. [proxmox-host.md](docs/proxmox-host.md#rebuild)
3. VM 200 from `proxmox/etc/pve/qemu-server/200.conf`, then NixOS from `nixos/`. [nixos-guest.md](docs/nixos-guest.md#rebuild)
4. Strata source build + model download. [strata.md](docs/strata.md#rebuild)
5. pi and Zed on the workstation. [pi-client.md](docs/pi-client.md)
6. Service LXCs. [services.md](docs/services.md)

## History

Everything that went wrong and what fixed it is in [docs/changelog.md](docs/changelog.md): the Z690
memory-channel fault, the 4-DIMM instability on the Z790, and the pi auto-compaction loop.

## Next up

Plan and status: [docs/plan-next.md](docs/plan-next.md). Done on 10-30: Phase 0 (96 GB, second-slot config),
Phase 1 (services), the sandbox and web search (Phase 2), pi and Zed (Phase 3), and the `local-worker`
subagent (Phase 4).

- **Watch the thermal logs** after the move to the rack and the 10-30 oops; retune fans if needed.
- **Reserve .60–.66** in the router; public access later.
- **Tools still to add:** library docs lookup for coding, shared memory, read-only Proxmox/NixOS status.
- **Strata tuning left:** huge pages for the expert arena, a power cap above 275 W.
- **Two models, one per GPU:** a small decision/router model on one 3090 and Qwen3.6-35B (or a 27B dense
  model) on the other. Flash-Next would lose half its expert cache on one card, so benchmark the trade.
- **Qwen3.6 on Strata, if revisited:** `--vision cpu` + 32K context frees ~3 GB for ~25 more experts per
  layer; MTP drafts only at temperature 0; or llama.cpp with Q8_0 split across both cards, all in VRAM
  ([results](benchmarks/standard/README.md#qwen36-35b-a3b-q6--q8-2026-10-30)).
- **Pi Durable:** evaluate over the coming months.
