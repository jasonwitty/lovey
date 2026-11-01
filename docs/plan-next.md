# Next steps: Open WebUI, shared tools, coding clients, a local subagent

Drafted 2026-10-30, updated the same evening with Jason's answers (bottom). Order is the build order.

**Status (2026-10-31):** built and verified as described in [services.md](services.md):

| Item | Status |
|---|---|
| Memory speed | kept at 5600 (Jason's call: used for a day plus earlier benchmarks); thermal + MCE logging added instead of a soak |
| VM 200 → 96 GB | done; standard benchmark unchanged |
| Second Strata slot | `strata-iq3_s-par2.json` made and benchmarked ([strata/README.md](../strata/README.md)); stays off, `strata-slots 2` on the guest switches it on (10-31) |
| Open WebUI, degoog (+MCP), Kokoro, Tika | running as OCI LXCs 211–214 and 218 (Open WebUI from the own `lovey-webui` image since 10-31: Catppuccin theme, Lovey) |
| Search + fetch (Phase 2.1) | degoog-mcp `search`/`scrape`; scraping through FlareSolverr (CT 217, headless Chromium) since 10-31, so Amazon/Newegg/CamelCamelCamel work. Google engine: captcha, not installed |
| Sandbox + egress proxy | running (CT 215/216), isolation tested, nightly backups; `nesting=1` (needed by Debian 13) |
| pi, Zed | web search added to both; Zed has Strata as a provider |
| local-worker subagent | in `~/.claude/agents/` |
| Library docs, shared memory, status tools, Piper/Home Assistant | not yet (library docs: leaning toward a local index) |
| Open WebUI over HTTPS | done (10-31): https://lovey.wittyoneoff.com via Nginx Proxy Manager, port forward on the Dream Machine Pro |

## Constraints that shape everything

- **Host RAM is the tight resource.** VM 200 pins all its RAM (passthrough). At 112 GB it leaves ~9 GB for
  Proxmox and every LXC; at **96 GB (approved)** it leaves ~25 GB. IQ3_S uses ~76 GB in the guest, rarely
  more than 64 GB of it busy. UD-Q4_K_XL (~82 GB) still fits; bigger quants don't anyway.
- **Memory stability first.** The host oopsed and rebooted at 20:15 on 10-30 under full load at 5600 MT/s
  (see [changelog](changelog.md)). Settle the memory speed before building services on the host, since bad
  RAM can also corrupt files written to disk (it did on 10-25).
- **Strata serves one request at a time** today. A second slot is wanted for rare overlap (see Phase 0).
- **VRAM is full** (23.8 of 24.5 GB per card). Embeddings, speech-to-text and text-to-speech run on the
  CPU: E-cores 24–31 are the host's, and VM 200 could drop to 16 vCPUs at no speed cost if needed.

## Phase 0: housekeeping

1. **Memory speed:** run the 15-min soak ([`proxmox/root/stab.sh`](../proxmox/root/stab.sh)) plus a memtest
   pass at 5600; if anything fails, go back to 4800 JEDEC (5600 bought +0.5% prompt speed, nothing on decode).
   Document the BIOS values either way in `docs/proxmox-host.md`.
2. **Shrink VM 200 to 96 GB** (`qm set 200 --memory 98304`, shut down, wait 30 s, start), re-run the
   standard benchmark.
3. **A second Strata slot, not default.** Strata's `--parallel 2` makes room for a second concurrent
   request, at the cost of VRAM (KV for the second slot comes out of the expert cache). Plan: a second config
   `strata-iq3_s-par2.json`, benchmark it single-request and two-at-once. If single-request speed drops more
   than a few percent, keep it as a config you switch to only when needed; otherwise make it the default.

## Phase 1: services as Proxmox OCI-image LXCs (one per service)

One LXC per service from its OCI image, on `vmbr0`, each with its data on a separate mount point so a
service can be swapped or stopped without losing data. All LAN-only for now; public DNS later, the way
Jason sets that up.

| Service | Image | What it adds | RAM | Notes |
|---|---|---|---:|---|
| **Open WebUI** | `ghcr.io/open-webui/open-webui` | chat UI, accounts, RAG, tools | 2 GB | ~5 accounts (Jason, wife, friends). Strata as an OpenAI connection; Ollama off. Built-in CPU embeddings and faster-whisper for speech-to-text. |
| **degoog** | `ghcr.io/degoog-org/degoog` | web search aggregator | ~0.5 GB | Port 4444. Set `DEGOOG_SETTINGS_PASSWORDS` (an unlocked instance lets anyone install extensions). |
| **degoog-mcp** | from degoog's `mcp.yml` | search as an MCP tool | ~0.2 GB | Open WebUI's built-in web search only speaks SearXNG/Google/Brave…, not degoog, so search reaches Open WebUI, pi and Zed through MCP. |
| **TTS** | see below | text to speech | 1–2 GB | OpenAI-compatible `/v1/audio/speech`, which Open WebUI uses directly. |
| **Tika** | `apache/tika` | text from PDFs, Office docs | 1 GB | Open WebUI's content-extraction setting. |
| **Sandbox** | Debian | a shell the model owns | 1–2 GB | Phase 2. |

Qdrant waits until Open WebUI's built-in vector store is too slow.

**Text to speech: Piper or Kokoro.** Piper is fast and tiny on CPU but sounds robotic next to newer models.
**Kokoro-82M** (`Kokoro-FastAPI`, OpenAI-compatible, CPU) sounds much more natural and still runs faster than
real time on a few cores. Suggestion: Kokoro for Open WebUI; add Piper (Wyoming protocol) only if Home
Assistant needs a voice, since that is what HA speaks natively. Both are an LXC each, swappable.

Checks for "done": a chat with a cited web search, a PDF answered from an upload, a spoken answer, a second
account that can't see the first's chats, and the standard benchmark unchanged with everything idle.

## Phase 2: the shared tool layer (MCP) and the sandbox

Run tools once as MCP servers (streamable HTTP) and point every client at them: Open WebUI (native MCP),
pi (built-in MCP), Zed (context servers), Claude Code.

1. **Search** via degoog-mcp, plus a **fetch** tool (page to markdown).
2. **Sandboxed shell** in its own unprivileged LXC, with an MCP server exposing `run(command)` and
   `read/write file`:
   - The model is told it owns the box: install anything (`apt install ripgrep`), run scripts, check the time
     or its own hardware, keep notes in `/notes` (a persistent mount point).
   - **No escape:** unprivileged LXC, no host mounts, no nesting, no access to the Proxmox API.
   - **No egress except package installs:** Proxmox firewall on the LXC drops all outbound traffic except
     to a small proxy that allows a domain list (Debian mirrors, PyPI, maybe npm/crates). No mail, no chat
     APIs, no Hugging Face, no LAN hosts except DNS and the proxy.
   - A nightly snapshot, so a wrecked sandbox rolls back in one command.
   - The model gets told the rules in Open WebUI's system prompt for the tool.
3. **Library docs lookup** for coding (Context7-style MCP, or a local docs index).
4. **Memory** shared across clients (later; the sandbox's `/notes` covers ad hoc storage first).
5. Later: read-only Proxmox/NixOS status tools, Home Assistant.

Tools stay read-only by default, except the sandbox, which is safe because of where it runs.

## Phase 3: coding clients (Zed and pi first)

| Client | Status | Plan |
|---|---|---|
| **pi** 1.4.0 | working ([pi-client.md](pi-client.md)) | add search, fetch and docs MCP servers; keep budget-compaction |
| **Zed** 1.26.2 | Claude only (ACP) | add Strata as an OpenAI-compatible provider; Phase 2 servers as context servers |
| opencode | not installed | later |
| Pi Durable | not installed | evaluate over the coming months; notes go in `docs/` as Jason learns it |

## Phase 4: a local subagent Claude Code can boss around

- **Start simple:** `.claude/agents/local-worker.md`, which runs
  `pi -p --mode json --no-session --thinking medium "<task>"` with a tool allowlist and reports the answer.
- **Then:** a small MCP `delegate(task, files)` tool so any client can use the local model as a worker.
- With a second Strata slot (Phase 0), delegated work doesn't block Jason's own chat.

## Phase 5: model experiments (later)

- **Two models, one per GPU:** a small fast decision/router model on one 3090, Qwen3.6-35B or a 27B dense
  model on the other. Flash-Next on one card loses half its expert cache, so this trades main-model speed
  for a second model. One benchmark.
- **Qwen3.6 on Strata, tuned:** `--vision cpu` and a 32K context for more experts in VRAM; or llama.cpp
  with Q8_0 split across both cards.
- Huge pages for the expert arena; a power cap above 275 W.

## Answers (2026-10-30)

1. Shrink VM 200 to ~96 GB: **yes** (rarely over 64 GB used).
2. LXC style: **Proxmox OCI-image LXCs, one per service**, so tools can be swapped without deleting them.
3. Open WebUI users: **~5 accounts** (household and friends); no public DNS yet.
4. Coding clients: **Zed and pi**; others later.
5. Pi Durable: evaluate and learn over the coming months.
6. Search: **degoog**, not SearXNG. Text to speech: Piper asked for; Kokoro suggested.
7. A second Strata slot for rare overlap, not tuned, not default.
8. A sandboxed shell the model owns, no breakout or egress.
