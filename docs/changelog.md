# Change log and fixes

Newest first. Each entry: what broke, the cause, and what fixed it.

## 2026-12-24: Lovey's web search and scrape returned nothing (degoog-mcp out of memory)

Symptom: in Open WebUI, Lovey's `search` and `scrape` calls came back empty and she reported having no
internet. From the LAN, `http://192.168.1.62:4443/mcp` accepted the TCP connection and then never
answered, with or without the token. degoog itself (CT 211) answered a search in 0.8 s; every other
service was up.

Cause: degoog-mcp (CT 212, one `bun` process) had been up 38 days and had grown from ~82 MB to its
256 MB limit plus all 128 MB of swap. Nothing was killed (`oom_kill 0`): the process sat in
uninterruptible sleep, thrashing (`memory.events` high ~6.2e9, ~1e12 file refaults), so the container
looked "running". Whether the growth is a leak or a cache that levels off is not known.

Fix: `pct reboot 212`, and the limit raised to 1 GB (`pct set 212 --memory 1024`;
[`212.conf`](../proxmox/etc/pve/lxc/212.conf)). The host had ~22 GB available.

Verified: after the reboot `initialize`, `tools/list`, a `search` (8 results, 0.9 s) and a `scrape` of
example.com (0.8 s) all answered over MCP with the real token, and in a fresh Open WebUI chat Lovey
searched, scraped and ran `health` (up 401 s); the raw `<tool_call>` text that had been showing in chat
was gone too. Not checked: how fast memory grows now; look at `memory.current` in a few weeks
([services.md](services.md#degoog-ct-211-and-degoog-mcp-ct-212)).

## 2026-12-23: every image failed with "cannot read the image <hash>.img"

Symptom: any request with an image got `400 the image could not be read: cannot read the image
<hash>.img`, from omp and from a direct API call alike: WebP, PNG, JPEG, even a 64x64 test PNG, on both
models. Text requests were fine, and `/health` still said `"images": true`. The journal had only the
same 400 line.

Cause: `serve/server.py` starts the image reader (`strata-vision`) with its working directory in a
`tempfile.mkdtemp` folder, writes each upload there as `<hash>.img`, and sends the reader that relative
name. The folder was in `/tmp` (the service's `PrivateTmp`), where systemd-tmpfiles removes anything
untouched for 10 days (`q /tmp 1777 root root 10d`). The service had been up since 2026-11-15 and the
folder sits empty between images, so it was removed. The server recreates the path when it is missing,
but the running reader keeps the deleted directory as its cwd (`/proc/<pid>/cwd` showed
`/tmp/strata-vision-… (deleted)`), so it never finds the file. Only a restart cleared it.

Fix: `TMPDIR=/var/lib/strata/tmp` in the service's environment, and a tmpfiles rule that creates that
directory with no age, so nothing cleans it ([`nixos/configuration.nix`](../nixos/configuration.nix)).

Verified: after `nixos-rebuild switch` the reader's cwd is `/var/lib/strata/tmp/strata-vision-…` and the
WebP that omp had sent was described correctly. A plain `systemctl restart strata` before the change
also brought images back. Not yet seen: the folder surviving more than 10 idle days. Each start makes a
new `strata-vision-…` folder there; check now and then whether old ones pile up.

## 2026-11-07: omp (oh-my-pi) wired to Strata, with budget compaction and degoog search

New omarchy workstation: pi 1.5 got `pi/` unchanged (the budget-compaction extension works on 1.5), and
oh-my-pi 18.18 got its own config in [`omp/`](../omp). Three things didn't carry over from pi:

- **Thinking effort.** omp rejects `thinkingFormat: "chat-template"`, and its `qwen-chat-template`
  sends no effort, so every level would think at full effort. Fix: `thinkingFormat: openai` (Strata
  also accepts a top-level `reasoning_effort`) plus `enable_thinking` via `extraBody`/`whenThinking`.
- **Compaction.** omp's `session_before_compact` hook only replaces its LLM-summary method, which runs
  after remote/snapcompact/handoff/shake. Fix: `compaction.methodOrder: [soft]` and an omp port of
  `budget-compaction.ts` (`completeSimple` instead of `streamSimple`).
- **Web search.** omp hides MCP tools behind `xd://` routes and Qwen called `mcp__web_search`
  directly, which failed. Fix: `degoog.ts` registers `degoog_search` / `degoog_scrape` as real tools.

Verified: a stand-in server showed `enable_thinking`/`reasoning_effort` correct for every level; omp and
pi both answered through Strata; a live omp turn used `degoog_search` + `degoog_scrape` and answered
correctly; a real omp compaction against Strata ("Compacting 15,957 tokens (limit 2500 words, thinking
off)") produced a sectioned checkpoint. Details: [omp-client.md](omp-client.md).

## 2026-11-02: VM 200 crashed (KVM EPT misconfig); host RAM is flipping bits at 4800 MT/s

Symptom: Strata stopped answering. VM 200 sat in `qmpstatus: internal-error` from 16:16:51 (`qm start`
answered "already running"). The host logged a KVM `handle_ept_misconfig` warning with a corrupted SPTE
(reserved bits set). It had been tainted `B` (BAD_PAGE) since 2026-10-31 04:49, with about 20 repeats of
`BUG: Bad page map in process ps pte:8000801d95047867` inside the VM's `memory-backend-memfd`. A normal
PTE would start `80000…`; this one has one extra bit (bit 47) set, the mark of a RAM bit flip.

Cause (likely): the 4-DIMM DDR5 is still marginal at 4800 MT/s JEDEC. It passed the 15-min soak, but it
fails after days of uptime or under sustained load. The crash came about 8 min into load after a long idle
stretch. Not thermal: the fan-daemon log shows peaks of CPU 71 °C and GPU 66 °C right before the crash.

Fix so far: full host reboot (`qm stop` + `qm start` alone didn't bring it back). After the reboot: 0 bad
pages, the VM auto-started, Strata answered after ~7 min, both GPUs at the 275 W cap. **Not fixed**: needs a
multi-hour memtest86+ or long `stab.sh` run, then 4400 MT/s, slightly higher VDD/VDDQ (~1.15–1.2 V), or
testing 2 DIMMs at a time to find a weak stick. Quick check for recurrence: `dmesg | grep -c "Bad page"`.

## 2026-10-31: 10G slowness was a bad switch port (USW-Aggregation port 6)

Symptom: lovey → LAN only 0.6–0.7 Gb/s over the new 10G link, ~0.4% TCP retransmits. Cause: port 6 on the
USW-Aggregation corrupts received frames (its `rx_errors` rose one-for-one with lovey's retransmits).
Reseating the DAC and turning TSO off didn't help. Fix: the same DAC moved to port 5. Verified: 0 errors
in 728k packets, 2.35 Gb/s from lovey to the 2.5G workstation (line rate).

## 2026-10-31: 10G NIC in service: active-backup bond with the onboard port

The Intel 82599 SFP+ card linked at 10G on the switch but was never configured (`iface nic2 inet manual`,
no `auto`), so it stayed down. Now `bond0` (active-backup, `nic2` primary, `eno2` backup, miimon 100) is
the port of `vmbr0`, with `hwaddress` keeping the old MAC. One IP, and the host and all guests fail over
together. Applied with `ifreload -a` under a 3-minute auto-rollback timer (cancelled after checks).
Verified: bond up on `nic2` at 10G; host, VM and CTs reachable (firewalled CTs via their allowed paths);
Open WebUI local and public, Strata, Kokoro, FlareSolverr and sandbox egress OK; switching the bond to
`eno2` and back by hand didn't drop the test traffic.

Speed, from the 2.5G workstation: in 2.35 Gb/s (line rate); out only ~0.6 Gb/s with ~0.4% TCP retransmits
(over `eno2`: 0.93 Gb/s, clean). UniFi shows ~0.4% receive errors on the switch port the DAC is in, so the
cable or its seating corrupts frames from lovey. Capping the send rate didn't help. Open; see
[proxmox-host.md](proxmox-host.md#network).

## 2026-10-31: Open WebUI over HTTPS at lovey.wittyoneoff.com

Browsers only allow the microphone on HTTPS (or localhost), so voice input didn't work on
`http://192.168.1.60:8080`. Jason published Open WebUI at https://lovey.wittyoneoff.com: the Dream Machine
Pro forwards the port to Nginx Proxy Manager, which terminates TLS and proxies to CT 218. Verified: the URL
answers 200 with a valid certificate, and `/api/config` reports sign-up off (new accounts are made by an admin).

## 2026-10-31: 3D-printed fan brackets in the repo

Added [`3d-print/`](../3d-print/README.md). It holds the over-PCIe 120 mm fan bracket we designed (OpenSCAD source,
STL and notes; handed over from a claude.ai chat) and credits the Printables
[Sliger 4U rear exhaust fan bracket v2](https://www.printables.com/model/1226856-sliger-4u-rear-exhaus-fan-bracket-v2) by 3B (CC0).
The bracket's grate and clearance measurements are still placeholders (see its README).

## 2026-10-31: Open WebUI gets a face: Catppuccin theme and Lovey (CT 218)

Jason asked for Catppuccin Frappé and for the unicorn-cat from his wallpaper to become lovey's personification.
New repo [`jason/lovey-webui`](https://gt.wittyoneoff.com/jason/lovey-webui): the upstream Open WebUI v0.12.5
image plus `custom.css` (Open WebUI paints from Tailwind's `--color-gray-*` scale, so remapping it re-themes
everything: Frappé under `html.dark`, Latte otherwise, mauve accents), Lovey drawn as SVG by `make_art.py`
(favicon, icons, splash, avatar), and the two presets renamed **Lovey** / **Lovey + sandbox** with a persona
prompt and new suggestions. Open WebUI refuses SVG avatars, so the presets carry a PNG and the CSS swaps in the
animated SVG. Built with podman and pushed as `gt.wittyoneoff.com/jason/lovey-webui:v0.12.5-lovey.0` (the
Gitea workflow is in place but has no runner or registry secrets yet). Deployed as CT 218 with CT 210's
settings and data volume; 210 stopped for rollback.

Gotcha: copying env lines only for keys the new image lacked skipped `WEBUI_SECRET_KEY`, `OPENAI_API_BASE_URL`
and `OPENAI_API_KEY`, because the image sets them to empty defaults. Fixed before starting by taking the old
CT's value for every key whose value differed. Verified: old login token still valid, presets and chats intact,
a UI chat used the sandbox tools and answered in character; screenshots of dark, light and splash checked.

## 2026-10-31: FlareSolverr scrape fixes (Amazon "not valid json", Newegg timeouts)

Symptom: from Open WebUI, Amazon pages failed with "delegated fetcher did not return valid json" and Newegg
timed out at 45 s. Causes: FlareSolverr wraps the page in JSON and an Amazon product page is ~2 MB, right at
degoog-mcp's `maxResponseBytes` (2 MB), so bigger replies were cut off; and up to 4 Chromium tabs at once in
2 cores / 2 GB (memory peaked at 2.13 GB, over the limit) were too slow. Fix: CT 217 to 4 cores / 4 GB;
`maxResponseBytes` 16 MB; scrape `concurrency` 2; client timeout 60 s with FlareSolverr's `maxTimeout` fixed at
50 s so its error arrives first. Verified: two Amazon product pages, Newegg and CamelCamelCamel in one call,
4/4 useful (one ASIN was a real 404) in 49 s, prices in the text; CT 217 memory peak 2.0 GB of 4.

## 2026-10-31: page scraping through FlareSolverr (CT 217)

Symptom: the model's `scrape` tool got 403 from Amazon, Newegg and CamelCamelCamel and fell back to price
aggregators that lag by hours. Cause: degoog-mcp fetched pages with a plain HTTP request (`renderer: static`);
those sites block that. There is no built-in browser mode (the only renderers are `static` and `delegated`).
Fix: FlareSolverr 3.5.2 (headless Chromium) as OCI LXC 217 at .68, firewalled like the egress proxy (in from
degoog/degoog-mcp/lovey, out to the internet only); degoog-mcp switched to `delegated` through it with a 45 s
timeout, and `scrape`/`bundle_search` text set to `full` so Open WebUI sees the page text. Also tried Google in
degoog through FlareSolverr's transport: Google serves a reCAPTCHA to this IP, so the engine was removed again.
Verified: `scrape` on the three sites, 3/3 useful in ~12 s with real prices (CamelCamelCamel RTX 3090 history);
search still 6 engines in 0.9 s; LAN unreachable from CT 217.

## 2026-10-31: Kokoro (read aloud) hung at its memory limit

Symptom: Open WebUI's read aloud stopped working; Kokoro's `/health` timed out. Cause: CT 213 sat at its 2.5 GB
limit with its 512 MB swap full, so it thrashed instead of being OOM-killed (no OOM event, nothing in the logs;
seen in `/sys/fs/cgroup/lxc/213/memory.events`, `high` 1M+). Kokoro idles at ~2 GB and grows to ~3.6 GB of
its own memory after long passages. Fix: `pct set 213 --memory 6144`, restarted. Verified: health 200, a short
sentence in 0.6 s, five ~1,000-character passages in 22-43 s each, app memory flat at ~3.6 GB.

## 2026-10-30 (late night): `strata-slots` toggle

Jason wants to try living with one slot, with a quick way to add a second when needed. The Strata unit now
starts through a small wrapper that reads `/var/lib/strata/slots` (`2` → `strata-iq3_s-par2.json`, anything
else → `strata-iq3_s.json`), and `strata-slots [1|2]` sets it and restarts Strata. Default stays 1.
Verified: after `nixos-rebuild switch` and a restart, the log shows
`config: strata-iq3_s.json` and Strata comes up ready. Commands collected in the README's "Handy commands".

## 2026-10-30 (late night): services, sandbox, clients, thermal logging

Built the plan ([plan-next.md](plan-next.md), details in [services.md](services.md)). Memory stays at 5600
MT/s (Jason's call); the server also moved from the bench to the rack, so logging comes first:

- **Thermal logging:** `lovey-thermal-log` on the host (CPU temps, package watts, throttle events, board and
  NVMe temps, fans, pumps; CSV every 15 s), `gpu-thermal-log` in the guest (temps, power, clocks, throttle
  reasons), and `rasdaemon` for machine checks. The host showed 154 package-throttle events in its first
  ~10 min after the reboot, at idle; the logs will show whether that keeps happening.
- **VM 200 112 → 96 GB:** standard benchmark unchanged (`d1e7da0c`); the host now has ~25 GB for LXCs.
- **Second Strata slot:** `strata-iq3_s-par2.json` (`"parallel": 2`). Single requests −6–19%; four at once,
  median first token 6.4 → 3.6 s at half speed per stream. Kept as an on-demand config, not the default
  ([results](../benchmarks/standard/README.md#second-slot-parallel-2-2026-10-30)).
- **LXCs 210–216:** Open WebUI 0.12.5, degoog + degoog-mcp (9 engines from the official store), Kokoro TTS,
  Tika, the sandbox and its squid egress proxy. Gotchas recorded in services.md: `umask 077` breaks OCI
  extraction; add mount points after `pct create`; Debian 13 CTs need nesting.
- **Sandbox:** MCP shell (`run`/`read_file`/`write_file`, bearer token, `mcp<2` because SDK 2.x renamed
  FastMCP). Out only through the proxy to Debian/PyPI/npm/crates; verified HF, GitHub, POST, DNS, LAN,
  Strata and the Proxmox UI blocked. `/notes` is a host bind mount; rollback by nightly vzdump.
- **Open WebUI:** Strata model with native tools, web search for everyone, a "Lovey + sandbox" preset for
  admins; tags/follow-ups/autocomplete off to spare the single slot. End-to-end chat used the sandbox
  (ripgrep install, a note in `/notes`) and cited a web search. Self sign-up turned itself off once the
  admin existed; admins add accounts.
- **Clients:** pi gets the `web` MCP server (`pi/mcp.json`); Zed gets Strata as a provider plus `web`
  (`zed/settings.json`); Claude Code gets the `local-worker` subagent (pi in print mode, read-only tools by
  default). Gotcha: `pi -p` waits on stdin when run from a script; use `< /dev/null`.

## 2026-10-30 (night): host kernel oops and reboot at 5600 MT/s

**Symptom:** Strata went away mid-generation at 20:15:07 (pi was writing an `edit` tool call); everything
was back ~20:19. Not a Strata crash: the whole host rebooted.

**Cause (likely):** a kernel oops on the host at 20:14 (pstore record, `/var/lib/systemd/pstore/1793416525`):
`BUG: unable to handle page fault … RIP smaps_pte_range`, in a `ps` reading `/proc/*/smaps_rollup`, with a
garbage page-table pointer (`PGD 0`). `panic_on_oops=1` and `panic=10` turned it into a reboot. A corrupt
kernel pointer in ordinary code is the same signature as the 10-25 crashes at 5400/5200 MT/s. It came under
full load (CPU 85°C, fans at 100%, both GPUs busy) about 28 h after the change to 5600 MT/s. One event, so
not proven, but memory at 5600 is the prime suspect.

**Next:** soak test at 5600 (`stab.sh`, memtest); if it fails, back to 4800 JEDEC (5600 only bought +0.5%
prompt speed). Service build-out waits on this ([plan-next.md](plan-next.md)).

## 2026-10-30 (evening): Qwen3.6-35B Q6 / Q8 tested; back to IQ3_S

**Why:** UD-Q4_K_XL was usable but no big quality jump in practice, so not worth −40% decode; asked what
Q6/Q8 would look like. Flash-Next UD-Q6_K_XL / Q8_0 need ~118 / ~136 GB of RAM for their experts (Strata's
docs), more than the guest's 109 GiB, and score only +1.5 points over Q4 on Strata's yardstick: not tried.

**Tried:** Qwen3.6-35B-A3B UD-Q6_K_XL and Q8_0 (`setup.sh --family qwen36 --model … --no-start`; 32.6 + 37.8 GB,
SHA-256 checked; existing configs left byte-identical, backup in `/var/lib/strata/backup-2026-10-30/`).
Strata runs Qwen3.6 on one GPU, so only 77–90 of 256 experts per layer fit in VRAM and the rest run on the
CPU; MTP drafts only on greedy requests. Standard benchmark: prompt 807 / 834 (Q6) and 691 / 715 (Q8) tok/s at
4K / 16K vs 851 / 1,928 for Flash-Next Q4; decode 37–69 tok/s, ~half of Q4 at 16K. Q8_0 crashed once
(`illegal memory access`, `q36_engine.cu:2287`, watchdog restart), 11/12 sanity checks. Results:
[benchmarks/standard](../benchmarks/standard/README.md#qwen36-35b-a3b-q6--q8-2026-10-30).

**Now:** `strataConfig = "strata-iq3_s.json"` again (`nixos-rebuild switch`). The Qwen3.6 files stay in
`/models/strata/models/qwen36-*` were deleted afterwards (models, packs, guest configs and logs; redacted
configs stay in `strata/`). IQ3_S verified: standard benchmark `848332f9` 1,752 / 3,022 prompt, 112–122
decode, 12/12, same as 10-27; pi from the workstation answers. Next steps drafted in
[plan-next.md](plan-next.md).

## 2026-10-30: VM 200 at 24 vCPUs; core count and RAM speed don't limit Strata

**Question:** 4 E-cores added to VM 200 (`cores: 20`, `affinity: 0-19`) looked unused. **Finding:** Strata
used them (18 pool workers on guest CPUs 1–18, host thread on 0, CPU 19 spare); nothing to configure. But
host threads 0–15 are the 8 P-cores *with* their hyperthread siblings, so 20 vCPUs ran on 12 physical
cores.

**Change:** `qm set 200 --cores 24 --affinity 0-23` (8 P-cores + HT, 8 E-cores; E-cores 24–31 left for the
host). Benchmarked with RAM newly at 5600 MT/s: 20, 24, 16 (no SMT sharing) and 8 (P-cores only) vCPUs all
gave the same prompt speed (849–852 / 1,928–1,929 tok/s at 4K / 16K, UD-Q4_K_XL) and decode within noise;
4800 → 5600 MT/s gave +0.5% prompt. The GPU expert cache serves 85–95% of routed experts, so the CPU pool
mostly waits. 12/12 sanity checks in every arm. Results:
[benchmarks/standard](../benchmarks/standard/README.md#vcpu-layout-2026-10-30).

**Gotcha:** `qm start` right after `qm shutdown` fails with `vfio 0000:01:00.0: Could not open
'/dev/vfio/20': Device or resource busy`; wait ~30 s before starting.

## 2026-10-28: VM 200 didn't start after a host reboot

After a host restart, Strata looked down: VM 200 had no `onboot` flag, so llm-nixos stayed off until
it was started by hand (`strata.service` itself is enabled and came up fine once the guest booted,
ready ~2.5 min after VM start). Fixed with `qm set 200 --onboot 1`.

## 2026-10-27: switched to UD-Q4_K_XL for testing

`strataConfig = "strata-unsloth-ud-q4_k_xl.json"`, `nixos-rebuild switch`. Loads in 2 min 22 s with all
71.7 GiB of experts in RAM (82 GB used, 27 GB available) and 5,328 experts in VRAM. Standard benchmark,
two runs after fresh restarts: prompt 846 / 1,918 tok/s at 4K / 16K (IQ3_S: 1,742 / 3,023), decode
~66–76 tok/s (IQ3_S ~111–125); 12/12 sanity checks. Much slower; kept active only to test quality with
husky-bench. Results: [benchmarks/standard](../benchmarks/standard/README.md#quant-iq3_s-vs-ud-q4_k_xl).
To go back: set `strataConfig` to `strata-iq3_s.json` and rebuild.

## 2026-10-27: UD-Q4_K_XL installed, configs tracked per model

Downloaded Unsloth's UD-Q4_K_XL (111 GB, SHA-256 checked by setup) to test a bigger quant than IQ3_S: Strata's
own yardstick puts it at 93.1% same-top-token as Q8_0 vs 87.7% for IQ3_S (mean KL 0.056 vs 0.144). Setup's
check says all 77 GB of its experts fit in the guest's 110 GB. `setup.sh --no-start` wrote
`strata-unsloth-ud-q4_k_xl.json` beside `strata-iq3_s.json`, which it left byte-identical (compared with
the backup in `/var/lib/strata/backup-2026-10-27/`).

Configs are now tracked one file per model in [`strata/`](../strata/README.md), which records which is
active. `nixos/configuration.nix` picks it with `strataConfig`; pi's `models.json` lists both model ids.
Still serving IQ3_S until the switch.

## 2026-10-27: power cap 250 W vs 275 W

With the case closed, alternating runs (250/275/250/275, fresh restart each) gave +4.6% prompt speed at
16K at 275 W (2,892 → 3,023 tok/s) and +1.6% at 4K; decode was unchanged within noise. Peak temps went
from 51/59°C to 53/63°C. **Kept:** `nvidia-power-limit.service` in
[`nixos/configuration.nix`](../nixos/configuration.nix) now sets 275 W at boot (applied with
`nixos-rebuild switch`; Strata kept running). Results:
[benchmarks/standard](../benchmarks/standard/README.md#power-cap-250-w-vs-275-w).

## 2026-10-26 (night): first standard benchmark and tuning arms

Ran Strata's `standard-v1` suite on the idle server, then one arm per tuning flag with a fresh restart
each. Baseline: 2,881–2,938 prompt tok/s at 16K, decode ~110–131. `--adapt-async 1` neutral,
`--pipeline-windows 2` −10–12% decode, `--prefill auto:32768` −22% prompt at 16K. No config change kept;
the original `strata-iq3_s.json` was restored (byte-identical, backup at
`/var/lib/strata/strata-iq3_s.json.orig-2026-10-26`). Results:
[benchmarks/standard](../benchmarks/standard/README.md).

## 2026-10-26 (evening): compaction loop again, summary snowball

**Symptom:** the same "generation hit the token cap" loop, now at the 32K cap, retrying every ~4 min
on a long `husky-walk` session.

**Cause:** pi's update prompt makes every compaction preserve the whole previous summary. After 13
compactions it was 86.6K chars (~22K tokens); thinking (~11K, ending on its own) plus rewriting it
exceeded 32,768 tokens. Not a model loop: the content was unique, just never trimmed. A ~22K summary
plus the 20K kept tail also made compactions come sooner.

**Fix:** [`pi/extensions/budget-compaction.ts`](../pi/extensions/budget-compaction.ts), a pi
extension that writes a fresh checkpoint with thinking off and enforces a 2,500-word limit (condense
passes, since the model ignored the limit when only asked). On a copy of the session: 44.5 s, 1,183
words, 23K tokens of context afterwards. See
[pi-client.md](pi-client.md#summary-snowball-and-the-budget-compaction-extension).

## 2026-10-26: pi auto-compaction loop

**Symptom:** on long pi sessions, "Auto-compaction failed: Summarization failed: generation hit the
token cap and the summary is incomplete", retried every ~2 minutes, forever. `/thinking off` +
`/compact` also failed.

**Cause:**
1. Pi caps the summary request at the model's `maxTokens` (was 16384). Strata gave thinking 75% of
   that (12288), leaving ~4K for the summary, and every attempt ran to 16384 tokens (`length`).
2. Pi's thinking level never reached Strata: the compat had `supportsReasoningEffort: false` and no
   `thinkingFormat`, so pi sent no thinking control and Strata thought at full effort on every
   request. That's why the thinking-off workaround did nothing.

**Fix** (in [`pi/`](../pi)):
- `maxTokens` 16384 → 32768
- `compaction: { reserveTokens: 32768, keepRecentTokens: 20000 }` (compact at ~98K instead of ~115K)
- compat `thinkingFormat: "chat-template"` + `chatTemplateKwargs` for `enable_thinking` and
  `reasoning_effort`

Verified: `pi -p --thinking off` produced no thinking; `--thinking medium` got a 24,576-token
budget; the stuck session compacted with thinking off.

## 2026-10-26: Strata, firewall, fans, GPU tuning

- Strata installed and serving IQ3_S ([strata.md](strata.md)). NixOS firewall turned on (22, 8080).
- `lovey-fans` fan control on the host, `gpu-temp-push` in the guest.
- 250 W cap and gpu-unlock in the guest ([nixos-guest.md](nixos-guest.md#gpu-tuning)).
  `configuration.nix.pre-unlock` on the guest is the config from before; generation 1 is plain.
- Guest switched to static IP, NetworkManager removed.

## 2026-10-25: board swap and 4-DIMM instability

Moved to ASUS Maximus Z790 Hero + i9-14900KS, 4× 32 GB, both 3090s.

| Memory speed | Result |
|---|---|
| 5400 MT/s | Bootloop: kernel oopses at `RIP 0x0` in `pve-startall`, `qm`/`pveversion` segfaults |
| 5200 MT/s | Random `pvesm status` segfaults, host dropped off the network within minutes |
| **4800 JEDEC, 1.1 V** | Stable: 15-min soak ([`root/stab.sh`](../proxmox/root/stab.sh)) with 0 failures |

- Every PVE/Perl file checksum-verified clean: the corruption was in RAM, not on disk. Cause is
  4-DIMM speed, not CPU degradation.
- Cheap tell: "Initramfs unpacking failed: ZSTD-compressed data is corrupt" at boot means memory is
  unstable on this box. It disappears at 4800.
- `vmbr0` moved to `eno2` (Proxmox pins NIC names to MACs).
- NixOS 26.05 installed in VM 200, which got both GPUs and 112 GB.

## 2026-10-12: Z690 memory channel A fault

On the original MSI Z690 Carbon, memory channel A was contact-marginal: under load the box hard-froze
(purple/static on the iGPU, no logs). Memtest froze with 4 DIMMs or one DIMM in A after ~4 min with
0 errors; channel B alone was stable. CPU and RAM were cleared on another board. Resolved by moving
to the Z790 Hero. Crash-capture sysctls from this debugging are still on the host.
