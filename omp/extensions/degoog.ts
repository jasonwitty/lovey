/**
 * degoog bridge for omp: exposes lovey's degoog-mcp `search` and `scrape` as first-class tools.
 *
 * omp lists MCP tools behind its route system (xd://mcp__web_search) rather than in the tool list, and
 * Qwen3.8-Flash-Next on Strata tries to call `mcp__web_search` directly, which fails. pi declares the
 * same two tools directly (pi/mcp.json toolExposure), so this keeps omp on par. omp's own cloud
 * `web_search` stays enabled alongside.
 *
 * Server: degoog-mcp on lovey CT 212 (http://192.168.1.62:4443/mcp, MCP streamable HTTP).
 * Token: ~/.config/lovey/degoog-mcp-token (DEGOOG_MCP_TOKEN in lovey:/root/service-secrets.env).
 * Install: copy to ~/.omp/agent/extensions/ and restart omp.
 */

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const URL = process.env.DEGOOG_MCP_URL || "http://192.168.1.62:4443/mcp";
const TOKEN_FILE = join(homedir(), ".config/lovey/degoog-mcp-token");
const TIMEOUT_MS = 90_000;

let sessionId: string | undefined;
let nextId = 1;

function headers(): Record<string, string> {
	const token = readFileSync(TOKEN_FILE, "utf8").trim();
	const h: Record<string, string> = {
		Authorization: `Bearer ${token}`,
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
	};
	if (sessionId) h["Mcp-Session-Id"] = sessionId;
	return h;
}

/** Parses a JSON or SSE response body into the JSON-RPC message carrying `id`. */
function parseBody(text: string, id: number | undefined): any {
	const candidates = text.trimStart().startsWith("{")
		? [text]
		: text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
	for (const c of candidates) {
		try {
			const msg = JSON.parse(c);
			if (id === undefined || msg.id === id) return msg;
		} catch {
			// not JSON, skip
		}
	}
	return undefined;
}

async function rpc(method: string, params: unknown, signal?: AbortSignal, notify = false): Promise<any> {
	const id = notify ? undefined : nextId++;
	const body = JSON.stringify(notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params });
	const res = await fetch(URL, {
		method: "POST",
		headers: headers(),
		body,
		signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
	});
	const sid = res.headers.get("mcp-session-id");
	if (sid) sessionId = sid;
	if (notify) return undefined;
	const text = await res.text();
	if (!res.ok) throw Object.assign(new Error(`degoog-mcp HTTP ${res.status}: ${text.slice(0, 200)}`), { status: res.status });
	const msg = parseBody(text, id);
	if (!msg) throw new Error(`degoog-mcp: no response for ${method}`);
	if (msg.error) throw new Error(`degoog-mcp ${method}: ${msg.error.message ?? JSON.stringify(msg.error)}`);
	return msg.result;
}

async function connect(signal?: AbortSignal): Promise<void> {
	sessionId = undefined;
	await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "omp-degoog-bridge", version: "1" } }, signal);
	await rpc("notifications/initialized", {}, signal, true);
}

async function callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
	if (!sessionId) await connect(signal);
	let result: any;
	try {
		result = await rpc("tools/call", { name, arguments: args }, signal);
	} catch (e: any) {
		// Session expired or server restarted: reconnect once.
		if (e?.status !== 400 && e?.status !== 404) throw e;
		await connect(signal);
		result = await rpc("tools/call", { name, arguments: args }, signal);
	}
	const text = (result?.content ?? [])
		.filter((c: any) => c.type === "text")
		.map((c: any) => c.text)
		.join("\n");
	if (result?.isError) throw new Error(text || `degoog ${name} failed`);
	return text || "(no results)";
}

/** Drops undefined values so degoog applies its own defaults. */
function clean(o: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

export default function (pi: ExtensionAPI) {
	const z = pi.zod;

	pi.registerTool({
		name: "degoog_search",
		label: "degoog search",
		description:
			"Search the web privately through degoog on lovey (the home server). Returns compact ranked results " +
			"with stable [S1] source ids and scrape recommendations. Follow up with degoog_scrape to read pages.",
		parameters: z.object({
			query: z.string().describe("Search query"),
			type: z.string().optional().describe("Search tab/type, defaults to web"),
			time: z.enum(["any", "hour", "day", "week", "month", "year"]).optional().describe("Time filter"),
			page: z.number().int().min(1).max(10).optional().describe("Result page, 1-10"),
			maxResults: z.number().int().min(1).max(50).optional().describe("Cap on returned results"),
		}),
		async execute(_toolCallId: string, params: any, signal?: AbortSignal) {
			const text = await callTool("search", clean(params), signal);
			return { content: [{ type: "text", text }] };
		},
	});

	pi.registerTool({
		name: "degoog_scrape",
		label: "degoog scrape",
		description:
			"Fetch explicit http(s) URLs through degoog on lovey (headless browser via FlareSolverr when needed) " +
			"and return cleaned evidence chunks, one row per URL including failures.",
		parameters: z.object({
			urls: z.array(z.string()).min(1).describe("http(s) URLs to fetch"),
			query: z.string().optional().describe("Optional query used to score evidence chunks"),
			maxChars: z.number().int().min(200).max(20000).optional().describe("Per-URL character budget"),
		}),
		async execute(_toolCallId: string, params: any, signal?: AbortSignal) {
			const text = await callTool("scrape", clean(params), signal);
			return { content: [{ type: "text", text }] };
		},
	});
}
