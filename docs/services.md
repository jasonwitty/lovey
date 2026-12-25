# Services on lovey (LXCs)

Built 2026-10-30 ([plan](plan-next.md)). Every service is its own LXC on `vmbr0`, LAN-only, started at boot.
App containers are Proxmox OCI-image LXCs (pulled with `pvesh create /nodes/lovey/storage/local/oci-registry-pull
--reference <image>`), so a service can be stopped, replaced or recreated without touching the others; their
data lives on a separate mount point. Configs (secrets redacted): [`proxmox/etc/pve/lxc/`](../proxmox/etc/pve/lxc).

| CT | Name | IP / URL | Image | Cores / RAM | Data | What for |
|---|---|---|---|---|---|---|
| 218 | openwebui | http://192.168.1.60:8080, public at https://lovey.wittyoneoff.com | [`gt.wittyoneoff.com/jason/lovey-webui`](https://gt.wittyoneoff.com/jason/lovey-webui) (Open WebUI 0.12.5 + theme) | 4 / 3 GB | mp0 16 GB `/app/backend/data` | chat UI, accounts, RAG, voice, tools |
| 210 | (old openwebui) | stopped | `ghcr.io/open-webui/open-webui:main` | | none (moved to 218) | rollback for the 10-31 swap; delete once happy |
| 211 | degoog | http://192.168.1.61:4444 | `ghcr.io/degoog-org/degoog:latest` (1.1.1) | 2 / 768 MB | mp0 2 GB `/app/data` | search aggregator |
| 212 | degoog-mcp | http://192.168.1.62:4443/mcp | `ghcr.io/degoog-org/mcp:latest` | 1 / 1 GB | mp0 1 GB `/data` (`mcp.yml`) | search + scrape as MCP tools |
| 213 | kokoro | http://192.168.1.63:8880/v1 | `ghcr.io/remsky/kokoro-fastapi-cpu:latest` | 4 / 6 GB | none | text to speech (OpenAI-compatible) |
| 214 | tika | http://192.168.1.64:9998 | `apache/tika:latest-full` (4.2.0, with OCR) | 2 / 1.5 GB | none | text from PDFs / Office docs |
| 215 | sandbox | http://192.168.1.65:8000/mcp | Debian 13 + [`sandbox/`](../sandbox) | 4 / 2 GB | bind mount `/var/lib/lovey/sandbox-notes` → `/notes` | a shell the model owns |
| 216 | egress | 192.168.1.66:3128 | Debian 13 + squid | 1 / 256 MB | none | the sandbox's only way out |
| 217 | flaresolverr | http://192.168.1.68:8191/v1 | `ghcr.io/flaresolverr/flaresolverr:latest` (3.5.2) | 4 / 4 GB | none | headless Chromium that fetches pages for degoog-mcp's `scrape` |

The IPs .60–.66 (and .68, 10-31) were free when taken but are not reserved in the router; **reserve them** (or move the DHCP pool)
so nothing else gets handed one.

**Secrets** live only on the host in `/root/service-secrets.env` (mode 600): `DEGOOG_PW` (degoog settings),
`DEGOOG_MCP_TOKEN` (bearer for degoog-mcp), `WEBUI_SECRET_KEY`, `OWUI_ADMIN_PW` (initial Open WebUI admin
password). The sandbox token is in CT 215 `/etc/sandbox-mcp/token`.

**Gotchas when creating OCI LXCs**
- Don't run `pct create` with `umask 077` set: the extracted directories end up unreadable and creation fails
  with `failed to create .../rootfs/bin: Permission denied`.
- Add data mount points with `pct set` *after* `pct create`; a mount point at creation hits the same error.
- Environment variables are `lxc.environment.runtime: KEY=value` lines in `/etc/pve/lxc/<id>.conf`.
- A data volume for an image that runs as uid 1000 must be owned by host uid 101000 (unprivileged mapping):
  `pct mount <id>; chown -R 101000:101000 /var/lib/lxc/<id>/rootfs/<path>; pct unmount <id>`.
- Debian 13 system containers need `features: nesting=1`, or `/tmp`, `/run/lock` and mqueue mounts fail.

**Swapping a service:** create the new one on a new CT id, point Open WebUI (or the clients) at it, stop the
old one (`pct stop`, `pct set <id> --onboot 0`). Delete it only when sure. Updating an OCI service: pull the
new image, create a new CT from it, move the data volume (`pct move-volume <old> mp0 --target-vmid <new>`).

## Open WebUI (CT 218)

- **Model:** Strata, `OPENAI_API_BASE_URL=http://192.168.1.67:8080/v1` + the Strata key. Ollama off.
  Two entries in the model list, both with Lovey's persona and avatar:
  - **Lovey** (everyone; id `qwen3.8-flash-next-iq3_s`): native tool calling, web search on.
  - **Lovey + sandbox** (admins only; id `lovey-sandbox`): the same plus the sandbox shell.
- **Accounts:** Open WebUI turned self sign-up off once the admin existed, so accounts are added by an admin
  (Admin panel → Users → +). Admin: "Jason" `jason@lovey.lan`, initial password `OWUI_ADMIN_PW` in
  `/root/service-secrets.env`; change the email and password in Settings → Account. Checked: a regular
  account sees the model with web search and no sandbox.
- **Tools (MCP, `TOOL_SERVER_CONNECTIONS`):** `web` (degoog-mcp; all users) and `sandbox` (admins only:
  it's one shared machine, so every user with access would see everyone's `/notes`).
  Open WebUI's built-in web search is off: it can't use degoog, which has no SearXNG-style API.
- **Documents:** Tika for extraction; embeddings with the built-in `all-MiniLM-L6-v2` on CPU.
- **Voice:** text to speech via Kokoro (`af_heart` voice; change under Admin → Settings → Audio), speech to
  text with the built-in faster-whisper `base` on CPU. The microphone only works over HTTPS (browsers block
  it on plain `http://` LAN addresses), so use https://lovey.wittyoneoff.com for voice input.
  Kokoro idles at ~2 GB and reaches ~3.6 GB after long passages, so CT 213 has 6 GB. If read aloud stops,
  `curl http://192.168.1.63:8880/health` timing out means it's stuck; `pct reboot 213` (~10 s).
- **Background calls off** to keep Strata's single slot free: tag, follow-up and autocomplete generation.
  Title generation stays on (one short request per new chat).
- Settings given by environment variables are only applied on first start; after that the Admin panel wins.

### The look, and Lovey (since 10-31)

The container runs [`jason/lovey-webui`](https://gt.wittyoneoff.com/jason/lovey-webui): the upstream image plus
a Catppuccin theme (Frappé in dark mode, Latte in light) and **Lovey**, a chubby pink unicorn-cat drawn after
the desktop wallpaper, as favicon, app icon, splash ("lovey is waking up…") and the models' animated avatar
(she blinks; her sparkles twinkle). The presets' system prompt gives the model her personality: warm, curious,
a little playful, answer first. All of it (art generator, CSS, presets, `apply-models.sh`) lives in that repo;
the name shows as "lovey (Open WebUI)" (Open WebUI adds the suffix; its licence allows rebranding at ≤50 users).

Build: Gitea Actions on push (`.gitea/workflows/build.yaml`, amd64, `provenance: false` for Proxmox's OCI pull),
tagged `<openwebui version>-lovey.<run>` and `latest`. Needs, once: a runner the repo can use (the Orange Pi
runners are registered to `socktop-webterm`/`homelab-k3s` only) and the repo secrets `REGISTRY_USERNAME`/
`REGISTRY_PASSWORD`. The first image, `v0.12.5-lovey.0`, was built with podman on the workstation and pushed.

**Updating** (new theme or new Open WebUI): push to lovey-webui, then on lovey:

```sh
pvesh create /nodes/lovey/storage/local/oci-registry-pull --reference gt.wittyoneoff.com/jason/lovey-webui:<tag>
pct create <new> local:vztmpl/lovey-webui_<tag>.tar --hostname openwebui --cores 4 --memory 3072 --swap 1024 \
  --rootfs nvme-thin:24 --net0 name=eth0,bridge=vmbr0,ip=192.168.1.60/24,gw=192.168.1.1,hwaddr=BC:24:11:CF:8E:49 \
  --nameserver 1.1.1.1 --unprivileged 1 --onboot 1
# copy every lxc.environment.runtime line from the old CT whose value differs (secret key, Strata URL/key,
# TOOL_SERVER_CONNECTIONS, ...), keeping the new image's WEBUI_NAME; the image's own ENV has empty defaults
pct stop <old>; pct set <old> --onboot 0
pct move-volume <old> mp0 --target-vmid <new> --target-volume mp0
pct start <new>
```

The 10-31 swap (210 → 218) was checked: existing logins kept working (same secret key), presets and chats
there, and a chat through the UI used `sandbox_run`/`sandbox_read_file`. Rollback: stop 218, move mp0 back,
start 210. Presets only (persona, suggestions): edit `models/*.json` there and run `apply-models.sh`.

Verified 10-30: a chat with the sandbox preset read the date and CPU, installed ripgrep, wrote
`/notes/first-note.md`, and answered "latest Proxmox VE" from a web search with citations (132 tok/s decode).

## degoog (CT 211) and degoog-mcp (CT 212)

A fresh degoog has no engines. Installed from the official store (via its API, same as Settings → Store):
Bing, Brave, DuckDuckGo, Startpage, Wikipedia, Reddit, Hacker News, DuckDuckGo News, Bing News. Google
isn't installed: even through FlareSolverr it gets a reCAPTCHA for this IP (tried 10-31). The FlareSolverr
transport is installed and configured (`http://192.168.1.68:8191/v1`) for engines that need it. To install more from the command line:

```sh
TK=$(curl -s -X POST -H 'Content-Type: application/json' -d '{"password":"<DEGOOG_PW>"}' \
  http://192.168.1.61:4444/api/settings/auth | jq -r .token)
curl -s -X POST -H "x-settings-token: $TK" -H 'Content-Type: application/json' \
  -d '{"repoUrl":"https://github.com/degoog-org/official-extensions.git","itemPath":"engines/<name>","type":"engine"}' \
  http://192.168.1.61:4444/api/store/install
pct reboot 212   # degoog-mcp caches the engine list at start
```

degoog-mcp's config is `/data/mcp.yml` in CT 212 (copy: [`degoog/mcp.yml`](../degoog/mcp.yml)). Every
`textMode` is `full` so the result text carries the snippets and page text (clients that ignore structured
results, like Open WebUI, would otherwise see only "8 results" or "3 useful").

**Scraping goes through FlareSolverr (CT 217)** since 10-31: `scrape.renderer: delegated`, the fetcher POSTs
`{"cmd":"request.get",...,"maxTimeout":50000}` to `http://192.168.1.68:8191/v1` and reads `solution.response`.
Client timeout 60 s (longer than FlareSolverr's 50 s, so FlareSolverr's own error comes back), 2 pages at a
time (each is a Chromium tab), and `maxResponseBytes` 16 MB: FlareSolverr returns the page inside JSON, and
an Amazon product page alone is ~2 MB, so the default 2 MB cut replies off ("did not return valid json").
A plain fetch got 403 from Amazon, Newegg and CamelCamelCamel; through Chromium all three returned real pages
(3 URLs in ~12 s). FlareSolverr's firewall ([`217.fw`](../proxmox/etc/pve/firewall/217.fw)) lets in only
degoog, degoog-mcp and lovey, and lets it out to the internet but not the LAN (checked: router, Strata and
the Proxmox UI time out). It handles Cloudflare-style checks, not captchas.
Tools: `search`, `scrape`, `bundle_search`, `discover` (plus admin tools `retry_engine`, `command`, `health`).

**If web search returns nothing** (Lovey's tools come back empty, or `curl -m 5 http://192.168.1.62:4443/mcp`
times out while the port still opens): degoog-mcp's memory grows over weeks (82 MB fresh, past 256 MB + all
its swap after 38 days) and at its limit it stalls instead of crashing. `pct reboot 212` (~1 min) fixes it;
the limit is 1 GB since 12-24 ([changelog](changelog.md)). Check with
`cat /sys/fs/cgroup/lxc/212/memory.current` on the host.

## Sandbox (CT 215) and egress proxy (CT 216)

A shell the model owns, reached as an MCP server ([`sandbox/sandbox-mcp.py`](../sandbox/sandbox-mcp.py):
`run`, `read_file`, `write_file`; bearer token; pinned to the `mcp<2` SDK). The server's instructions tell
the model it may do anything in the box, keep notes in `/notes`, and that the network is closed on purpose.

**Isolation**
- Unprivileged LXC (root inside is uid 100000 on the host), no host mounts except its own notes folder, no
  access to the Proxmox API. `nesting=1` is on (the plan said no nesting): Debian 13 boots degraded without
  it, and it's Proxmox's default for unprivileged CTs. It lets the model run containers inside, still behind
  the same firewall and proxy.
- Proxmox firewall on CT 215 ([`215.fw`](../proxmox/etc/pve/firewall/215.fw)): in only to :8000 from the LAN
  and ssh from lovey; **out only to the egress proxy** (no DNS, no LAN, no internet).
- CT 216 runs squid ([`sandbox/squid.conf`](../sandbox/squid.conf)): only the sandbox may use it, only
  GET/HEAD/CONNECT, only to Debian mirrors, PyPI, npm and crates.io. Its own firewall
  ([`216.fw`](../proxmox/etc/pve/firewall/216.fw)) allows DNS to 1.1.1.1 and web ports to the internet, never
  the LAN. Add a domain: edit `/etc/squid/squid.conf` in CT 216, `systemctl reload squid`.
- The datacenter firewall is on only so these per-guest rules apply. The host firewall is off
  (`nodes/lovey/host.fw`), and VM 200 and the other CTs have no enabled firewall, so nothing else is filtered.

Checked 10-30 from inside the sandbox: apt (ripgrep) and pip work; huggingface.co, github.com, a POST through
the proxy, direct internet, DNS, ping, Strata, the router and the Proxmox UI are all blocked. MCP without the
token: 401.

**Rollback:** `/notes` is a bind mount, so Proxmox can't snapshot CT 215; instead a backup job
(`sandbox-nightly`, 04:15, stop mode, keep 3, in [`jobs.cfg`](../proxmox/etc/pve/jobs.cfg)) plus a protected
"clean" backup from 10-30. Backups skip the bind mount, so restoring keeps `/notes`:

```sh
pvesm list local --content backup | grep 215     # pick one
pct stop 215 && pct restore 215 local:backup/vzdump-lxc-215-<date>.tar.zst --force
pct start 215
```

## Clients

- **pi:** `~/.pi/agent/mcp.json` ([`pi/mcp.json`](../pi/mcp.json)) adds `web`; `search` and `scrape` are
  declared directly, `bundle_search`/`discover` via tool search, the admin tools hidden. Check with
  `pi mcp list`. pi has its own local bash, so it doesn't get the sandbox.
- **Zed:** [`zed/settings.json`](../zed/settings.json): Strata as the `strata` OpenAI-compatible provider
  (128K context, 32K output, tools and images) and `web` as a context server. Key: `STRATA_API_KEY` from
  `~/.config/environment.d/strata.conf` (read at login), or paste it once under `agent: open settings` →
  LLM Providers → strata.
- **Claude Code subagent:** [`claude/agents/local-worker.md`](../claude/agents/local-worker.md), installed in
  `~/.claude/agents/`. It hands a bounded task to `pi -p --no-session` (read-only tools unless asked) and
  returns the answer marked unverified.

## Thermal logging (after the move to the rack)

- Host: `lovey-thermal-log.service` ([script](../proxmox/usr/local/bin/lovey-thermal-log.py)) writes
  `/var/log/lovey-thermal/<date>.csv` every 15 s: CPU package and hottest core, package watts, thermal
  throttle events and time, board/chipset/NVMe temps, radiator fans and pumps, load. 30 days kept.
- Guest: `gpu-thermal-log` ([configuration.nix](../nixos/configuration.nix)) writes
  `/var/log/gpu-thermal/<date>.csv` every 15 s per GPU: temp, power, clocks, utilization, VRAM, throttle
  reasons. 30 days kept.
- `rasdaemon` on the host records CPU machine-check events (`ras-mc-ctl --summary`).
- Kernel crash records land in `/var/lib/systemd/pstore/` (see the 10-30 oops in the changelog).
