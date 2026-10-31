# Next steps: Open WebUI, shared tools, coding clients, a local subagent

Draft for review, 2026-10-30. Nothing here is built yet. Order is a suggestion; each phase stands alone.

## Constraints that shape everything

- **Host RAM is the tight resource.** VM 200 pins 112 GB of the host's 125 GiB (passthrough locks all guest
  RAM), leaving ~9 GB for Proxmox and every LXC. With IQ3_S the guest uses ~76 GB and has ~33 GB free, so
  VM 200 can shrink to ~96 GB and hand ~16 GB to the LXCs. UD-Q4_K_XL (~82 GB used) would still fit;
  bigger quants would not. **Decide this first.**
- **Strata serves one request at a time** (capacity 1 slot; concurrent clients queue). Open WebUI, pi, Zed,
  opencode and a subagent all share it. Fine for one person; a subagent working while you chat will make
  you wait. Strata's `--parallel N` exists but costs VRAM (smaller expert cache) and has not been
  measured here.
- **VRAM is full** (23.8 of 24.5 GB on both cards). Embeddings, reranking and Whisper run on the CPU: 8
  E-cores are free on the host, plus the guest's spare capacity.
- **CPU:** the host keeps E-cores 24–31 (VM 200 has 0–23). Strata barely uses its CPUs, so VM 200 could
  drop to 16 vCPUs at no speed cost if the LXCs need more (see
  [benchmarks](../benchmarks/standard/README.md#vcpu-layout-2026-10-30)).

## Phase 0: housekeeping (small)

1. Shrink VM 200 to ~96 GB (`qm set 200 --memory 98304`, stop, wait 30 s, start), re-run the standard
   benchmark to confirm nothing changed.
2. Document the 5600 MT/s memory settings (BIOS values) in `docs/proxmox-host.md`.

## Phase 1: Open WebUI and its back-ends (LXCs on lovey)

One LXC per service (Proxmox OCI/Docker-image LXCs or plain Debian LXCs with Docker), all on `vmbr0`.

| Service | What it adds | RAM | Notes |
|---|---|---:|---|
| **Open WebUI** | chat UI, RAG, tools, users | 1–2 GB | Strata as an OpenAI connection (`http://192.168.1.67:8080/v1` + key). Disable its own Ollama. |
| **SearXNG** | web search for Open WebUI and every client | ~0.3 GB | Open WebUI's built-in web search speaks SearXNG JSON. degoog optional. |
| **Tika** | text from PDFs, Office docs | ~1 GB | Open WebUI's content-extraction engine setting. |
| **Qdrant** | vector store | 1–2 GB | Open WebUI can use Qdrant instead of its built-in Chroma; also usable by MCP memory tools. |
| Embeddings | RAG retrieval | ~1 GB | Start with Open WebUI's built-in sentence-transformers model on CPU; a separate server only if it's slow. |
| Whisper | voice input | 1–2 GB | Open WebUI has faster-whisper built in (CPU); a separate LXC only if wanted elsewhere. |

Checks for "done": a chat with web search that cites sources, a PDF question answered from an upload,
a tool call that runs (Phase 2), and the standard benchmark unchanged while Open WebUI is idle.

## Phase 2: one shared tool layer (MCP)

Instead of configuring tools per client, run a small set of MCP servers once (streamable HTTP, one LXC)
and point every client at them: Open WebUI (native MCP or via `mcpo`), pi (built-in MCP), Zed (context
servers), opencode (MCP config), Claude Code.

Candidate tools, most useful first for a local model:

1. **Web search + fetch** (SearXNG-backed search, a page-to-markdown fetcher): fills the model's
   knowledge cutoff.
2. **Library docs lookup** (a docs MCP such as Context7, or a local docs index in Qdrant): current API
   docs for coding.
3. **Git / code search** over local repos (read-only first).
4. **Memory** (notes in Qdrant or SQLite) shared across clients.
5. Later: Proxmox/NixOS read-only status tools, so a model can check the server itself.

Keep tools read-only by default; anything that writes or runs commands stays in the coding agents, which
already have permission prompts.

## Phase 3: coding clients

| Client | Status | Plan |
|---|---|---|
| **pi** 1.4.0 | working ([pi-client.md](pi-client.md)) | add the Phase 2 MCP servers; keep budget-compaction |
| **Zed** 1.26.2 | Claude only (ACP) | add Strata as an OpenAI-compatible provider in `settings.json`; Phase 2 servers as context servers |
| **opencode** | not installed | install, then `strata connect opencode --write --url http://192.168.1.67:8080` writes its config; `--check` sends a test prompt and tool call |
| **Pi Durable** | not installed | experimental Earendil package (beta, API changing): persistent, resumable agents. Try once Phases 1–2 work, for long-running tasks only |

For each: one real coding task, note thinking level / context settings that work, add a section to
`docs/` and the config (key redacted) to the repo, like `pi/`.

## Phase 4: a local subagent Claude Code can boss around

Goal: hand cheap, self-contained work (summarize a log, draft tests, search a codebase, first-pass
review) to the local model from a Claude Code session.

- **Start simple:** a Claude Code subagent (`.claude/agents/local-worker.md`) whose instructions say to run
  `pi -p --mode json --no-session --thinking medium "<task>"` with a tool allowlist (`--tools read,bash`
  or read-only), and report pi's answer. No new software; pi already talks to Strata.
- **If that works:** a tiny MCP server exposing `delegate(task, files)` that wraps the same call, so any
  MCP client (not only Claude Code) can use the local model as a worker.
- Watch for: the single Strata slot (delegated work blocks your own pi/Open WebUI use), and IQ3_S quality
  on tasks that need care. Give it bounded tasks with checkable output.

## Phase 5: model experiments (later)

- **Two models, one per GPU:** e.g. a small fast "router/decision" model on one 3090 and Qwen3.6-35B (or a
  27B dense model) on the other. Flash-Next IQ3_S currently uses both cards; on one card its expert
  cache halves, so this trades the main model's speed for a second model. Worth one benchmark.
- **Qwen3.6 on Strata, tuned:** `--vision cpu` and a 32K context free ~3 GB for ~25 more experts per layer;
  temperature-0 requests get MTP drafts. Or llama.cpp with Q8_0 split across both cards, all in VRAM.
- **Huge pages** for the expert arena and a **power cap above 275 W** (from the benchmark backlog).

## Open questions for you

1. OK to shrink VM 200 to ~96 GB RAM (Phase 0)? It rules out Flash-Next quants above UD-Q4_K_XL, which
   don't fit anyway.
2. LXC style: Proxmox's OCI-image LXCs per service, or one Docker LXC with compose for the whole stack?
3. Open WebUI just for you, or other household users too (accounts, exposure beyond the LAN)?
4. Which coding client matters most day to day: pi, Zed or opencode? That one goes first in Phase 3.
5. Pi Durable: anything specific you want from it (long tasks, shared sessions), or just evaluate?
