# omp client (omarchy)

[oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`) 18.18.1 on the omarchy workstation, pointed at
Strata. Config lives in `~/.omp/agent/`; the copies in [`omp/`](../omp) have secrets replaced with
`<...>` placeholders. pi 1.5 on the same machine uses [`pi/`](../pi) unchanged ([pi-client.md](pi-client.md)).

On the workstation the secrets live in `~/.config/lovey/strata-api-key` and
`~/.config/lovey/degoog-mcp-token` (0600). Both omp and pi run `!command` values, so the live configs
read them with `!cat …` and hold no secret themselves.

## models.yml

[`omp/models.yml`](../omp/models.yml) defines provider `strata` with the same models, window and
`maxTokens` as pi. Thinking needs a workaround:

- omp rejects pi's `thinkingFormat: "chat-template"`, and its `qwen-chat-template` format sends
  `enable_thinking` but **no effort**, so every thinking level would think at full effort.
- Strata also accepts `reasoning_effort` at the top level (verified: same output as inside
  `chat_template_kwargs`). So: `thinkingFormat: openai` + `supportsReasoningEffort: true` sends the
  effort, and `extraBody` sets `chat_template_kwargs.enable_thinking: false`, flipped to `true` by
  `whenThinking.extraBody`.

Checked against a stand-in server: off → `enable_thinking: false`, no effort; minimal…xhigh →
`enable_thinking: true` plus the matching `reasoning_effort`.

## config.yml

[`omp/config.yml`](../omp/config.yml): default model `strata/qwen3.8-flash-next-iq3_s`, thinking
`medium`, and pi's compaction thresholds (`reserveTokens: 32768`, `keepRecentTokens: 20000`).

`compaction.methodOrder: [soft]` matters: omp's default order tries `remote`, `snapcompact` (history
rendered as images), `handoff` and `shake` before the LLM summary (`soft`), and the
`session_before_compact` hook only replaces `soft`. Without it the budget extension rarely runs.

## extensions/budget-compaction.ts

[`omp/extensions/budget-compaction.ts`](../omp/extensions/budget-compaction.ts) is a port of
[pi's](../pi/extensions/budget-compaction.ts) (see [pi-client.md](pi-client.md#summary-snowball-and-the-budget-compaction-extension)):
same 2,500-word budget, prompts, condense passes and fallback. Differences: imports from
`@oh-my-pi/*`, a local `FileOperations` type, and since omp's `ModelRegistry` has no `streamSimple`,
calls go through `completeSimple` from `@oh-my-pi/pi-ai` with the key from
`ctx.modelRegistry.getApiKey(model)`. Calls pass no `reasoning`, so they run with thinking off.

**Handler time limit.** omp aborts every extension event handler after 30 s
(`EXTENSION_HANDLER_TIMEOUT_MS` in its `extensions/runner.ts`); only `tool_call` handlers have a
setting (`extensionHandlers.toolCallTimeoutMs`). A real compaction sends ~100K tokens and makes up to
four calls, so it takes minutes. Past 30 s omp prints
`Extension "…/budget-compaction.ts" error: handler timed out after 30000ms`, drops the handler's result
and writes its own summary, while the request the extension started keeps running on Strata's one slot.

omp exports the setter its own tests use, `testSetExtensionHandlerTimeoutMs`. The extension calls it at
load and raises the limit to 15 min (`OMP_COMPACT_TIMEOUT_MS` overrides). This applies to every
extension handler in the omp process, not only compaction. It is a test hook, so an omp update can
remove it: the extension then stands down with one warning and omp's own compaction runs alone.

Check that it is working: no timeout line at compaction, and the session file's compaction entries say
`"fromExtension":true`:

```sh
grep -h '"type":"compaction"' ~/.omp/agent/sessions/*/*.jsonl | wc -l                          # all compactions
grep -h '"type":"compaction"' ~/.omp/agent/sessions/*/*.jsonl | grep -c '"fromExtension":true'  # from the extension
grep -c "Extension handler timed out" ~/.omp/logs/*.log | grep -v ':0$'                         # logs with timeouts
```

## extensions/degoog.ts and mcp.json (web search)

[`omp/mcp.json`](../omp/mcp.json) adds degoog-mcp as the `web` server, but omp exposes MCP tools only
through `xd://mcp__…` routes, not the tool list. Qwen tried to call `mcp__web_search` directly and
failed. [`omp/extensions/degoog.ts`](../omp/extensions/degoog.ts) registers `degoog_search` and
`degoog_scrape` as real tools that call degoog-mcp's `search` / `scrape` over streamable HTTP
(initialize → session id → `tools/call`, reconnect once on 400/404, JSON or SSE replies). It reads the
token from `~/.config/lovey/degoog-mcp-token` on each call; `DEGOOG_MCP_URL` overrides the URL.

omp's own `web_search` (a cloud service) is left on too, by choice.

## Install

```sh
mkdir -p ~/.config/lovey && chmod 700 ~/.config/lovey
# put the Strata key and DEGOOG_MCP_TOKEN in strata-api-key / degoog-mcp-token, chmod 600
cp omp/models.yml omp/config.yml omp/mcp.json ~/.omp/agent/
cp omp/extensions/*.ts ~/.omp/agent/extensions/
# then replace the <...> placeholders, e.g. apiKey: "!cat /home/<you>/.config/lovey/strata-api-key"
# and "Authorization": "!echo Bearer $(cat /home/<you>/.config/lovey/degoog-mcp-token)"
```

Restart omp (extensions load at startup).
