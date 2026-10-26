# pi client (cosmic)

[pi](https://pi.dev) coding agent 1.4.0 on the workstation, pointed at Strata. Config lives in
`~/.pi/agent/`; the copies in [`pi/`](../pi) have the API key replaced with `<STRATA_API_KEY>`.

## models.json

[`pi/models.json`](../pi/models.json) defines provider `strata`:

- `baseUrl: http://192.168.1.67:8080/v1`, `api: openai-completions`
- `contextWindow: 131072` (matches Strata's `--max-context`)
- `maxTokens: 32768`
- `reasoning: true`, `input: text + image`
- `compat`:
  - `supportsDeveloperRole: false`, `supportsReasoningEffort: false`
  - `thinkingFormat: "chat-template"` with `chatTemplateKwargs`
    `{ enable_thinking: {$var: thinking.enabled}, reasoning_effort: {$var: thinking.effort, omitWhenOff: true} }`.
    **Without this, pi's thinking level never reaches Strata** and every request thinks at full effort.

## settings.json

[`pi/settings.json`](../pi/settings.json): default provider/model, thinking `medium`, and

```json
"compaction": { "reserveTokens": 32768, "keepRecentTokens": 20000 }
```

Pi compacts once context exceeds `contextWindow - reserveTokens`, so this starts at ~98K. Keep
`reserveTokens` ≥ `maxTokens`.

## Thinking levels

| pi level | What Strata does |
|---|---|
| off | No thinking |
| low | System note asking for brief thinking |
| minimal / medium | System note: think as much as the task needs |
| high / xhigh / max | Unrestricted thinking |

Use medium day to day, high for hard debugging or planning. Compaction reuses the session's level.

## How compaction works (and why it failed)

Pi sends one summary request containing everything except the last `keepRecentTokens`. Its output is
capped at the model's `maxTokens` and it uses the current thinking level. If the reply ends with
`stopReason: "length"`, pi refuses to save the partial summary ("generation hit the token cap and the
summary is incomplete") and tries again on the next turn. See the
[2026-10-26 changelog entry](changelog.md#2026-10-26-pi-auto-compaction-loop).

If it ever happens again: `/thinking off`, `/compact`, then set thinking back.

`maxTokens` costs no VRAM. Strata sizes the KV cache from `--max-context` / `--kv-resident` at engine
start; `max_tokens` is only a per-request stop, and Strata shortens it to the room left in the window.
