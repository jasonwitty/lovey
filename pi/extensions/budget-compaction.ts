/**
 * Budget compaction: replaces pi's summary step with one that has a size limit.
 *
 * Pi's default update prompt tells the model to "PRESERVE all existing information" from the previous
 * summary, so every compaction re-emits the whole old summary plus the new work. On a long session the
 * summary grows until rewriting it no longer fits in maxTokens, and auto-compaction fails forever with
 * "generation hit the token cap". This extension instead:
 *
 * - writes a fresh checkpoint from the previous summary + new messages, limited to WORD_BUDGET words,
 *   condensing finished work instead of copying it forward
 * - always summarizes with thinking off, so the whole output budget goes to the summary
 * - retries once at half the budget if the reply still hits the cap, then falls back to pi's default
 *
 * Install: copy to ~/.pi/agent/extensions/ and restart pi. Override the limit with PI_COMPACT_WORDS.
 */

import type { ExtensionAPI, FileOperations } from "@earendil-works/pi-coding-agent";
import { convertToLlm, serializeConversation } from "@earendil-works/pi-coding-agent";

const WORD_BUDGET = Number(process.env.PI_COMPACT_WORDS) || 2500;
const MAX_READ_FILES = 25;  // read-only files listed after the summary; modified files are always listed

const SYSTEM_PROMPT =
	"You write compact checkpoints of coding sessions so another assistant can continue the work. " +
	"You never continue the conversation, call tools or answer questions in it; you only output the checkpoint.";

function instructions(words: number, hasPrevious: boolean, focus?: string): string {
	return `Write ONE fresh checkpoint of this session${hasPrevious ? ", merging the previous checkpoint with the new messages" : ""}.

HARD LIMIT: at most ${words} words in total. This replaces the old checkpoint, it does not append to it.

Rules:
- Describe the CURRENT state, not the history. Condense finished work into short outcome bullets; merge
  related items; drop finished items that no longer matter for what comes next.
- Keep constraints, preferences and decisions that are still in force. Drop superseded ones.
- Keep exact file paths, function names, commands and error messages only where they are still needed.
- Leave out screenshot or temp-file lists, logs, tool output and code listings.
- If a part of the session is still in progress, say exactly where it stands.

Use this format:

## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context${focus ? `\n\nAdditional focus from the user: ${focus}` : ""}`;
}

function fileLists(ops: FileOperations): { readFiles: string[]; modifiedFiles: string[]; text: string } {
	const modified = new Set([...ops.edited, ...ops.written]);
	const modifiedFiles = [...modified].sort();
	const readFiles = [...ops.read].filter((f) => !modified.has(f)).sort();
	const shown = readFiles.slice(0, MAX_READ_FILES);
	const more = readFiles.length - shown.length;
	let text = "";
	if (shown.length) text += `\n\n<read-files>\n${shown.join("\n")}${more > 0 ? `\n(${more} more)` : ""}\n</read-files>`;
	if (modifiedFiles.length) text += `\n\n<modified-files>\n${modifiedFiles.join("\n")}\n</modified-files>`;
	return { readFiles, modifiedFiles, text };
}

export default function (pi: ExtensionAPI) {
	pi.on("session_before_compact", async (event, ctx) => {
		const { preparation, customInstructions, signal } = event;
		const { messagesToSummarize, turnPrefixMessages, previousSummary, firstKeptEntryId, tokensBefore, fileOps } =
			preparation;
		const model = ctx.model;
		if (!model) return;  // let pi handle it

		let body = "";
		if (previousSummary) body += `<previous-checkpoint>\n${previousSummary}\n</previous-checkpoint>\n\n`;
		if (messagesToSummarize.length)
			body += `<conversation>\n${serializeConversation(convertToLlm(messagesToSummarize))}\n</conversation>\n\n`;
		if (turnPrefixMessages.length)
			body += `<current-turn-start>\n${serializeConversation(convertToLlm(turnPrefixMessages))}\n</current-turn-start>\n` +
				"(The rest of the current turn is kept verbatim after the checkpoint.)\n\n";

		let words = WORD_BUDGET;
		for (let attempt = 1; attempt <= 2; attempt++) {
			try {
				ctx.ui.notify(`Compacting ${tokensBefore.toLocaleString()} tokens (limit ${words} words, thinking off)`, "info");
				// No `reasoning` option: thinking off. Strata gets enable_thinking=false via the chat-template compat.
				const response = await ctx.modelRegistry
					.streamSimple(
						model,
						{
							systemPrompt: SYSTEM_PROMPT,
							messages: [
								{
									role: "user",
									content: [{ type: "text", text: body + instructions(words, !!previousSummary, customInstructions) }],
									timestamp: Date.now(),
								},
							],
						},
						{ maxTokens: model.maxTokens, signal, cacheRetention: "none" },
					)
					.result();
				if (signal.aborted) return;
				if (response.stopReason === "length") {
					ctx.ui.notify(`Compaction summary hit the token cap at ${words} words`, "warning");
					words = Math.floor(words / 2);
					continue;
				}
				if (response.stopReason === "error") throw new Error(response.errorMessage || "summary request failed");
				const summary = response.content
					.filter((c): c is { type: "text"; text: string } => c.type === "text")
					.map((c) => c.text)
					.join("\n")
					.trim();
				if (!summary) throw new Error("empty summary");
				const files = fileLists(fileOps);
				return {
					compaction: {
						summary: summary + files.text,
						firstKeptEntryId,
						tokensBefore,
						usage: response.usage,
						details: { readFiles: files.readFiles, modifiedFiles: files.modifiedFiles },
					},
				};
			} catch (error) {
				if (signal.aborted) return;
				ctx.ui.notify(`Budget compaction failed (${error instanceof Error ? error.message : error}); using pi's default`, "error");
				return;
			}
		}
		ctx.ui.notify("Budget compaction hit the cap twice; using pi's default", "error");
		return;
	});
}
