import {
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import clipboard from "clipboardy";

const ACTIONS_PREFIX = "actions::";
const SUBMIT_PREFIX = `${ACTIONS_PREFIX}submit::`;
const PICK_ID = `${ACTIONS_PREFIX}pick`;
const DUMP_FILE = "SESSION.md";

interface Binding {
	/** Command id as written in keybindings.json, e.g. "actions::copy". */
	id: string;
	key: KeyId;
	/** Message text carried by `actions::submit::<text>` ids. */
	payload?: string;
}

function loadKeybindings(): Record<string, string> {
	const globalPath = join(getAgentDir(), "keybindings.json");
	const projectPath = join(process.cwd(), CONFIG_DIR_NAME, "keybindings.json");

	let globalBindings: Record<string, string> = {};
	let projectBindings: Record<string, string> = {};

	if (existsSync(globalPath)) {
		try {
			globalBindings = JSON.parse(readFileSync(globalPath, "utf-8"));
		} catch {
			// Ignore malformed global keybindings.
		}
	}

	if (existsSync(projectPath)) {
		try {
			projectBindings = JSON.parse(readFileSync(projectPath, "utf-8"));
		} catch {
			// Ignore malformed project keybindings.
		}
	}

	return { ...globalBindings, ...projectBindings };
}

function resolveBindings(): Binding[] {
	return Object.entries(loadKeybindings())
		.filter(([id]) => id.startsWith(ACTIONS_PREFIX))
		.map(([id, key]) => ({
			id,
			key: key as KeyId,
			payload: id.startsWith(SUBMIT_PREFIX)
				? id.slice(SUBMIT_PREFIX.length)
				: undefined,
		}));
}

// --- OSC 52 clipboard ------------------------------------------------------

// Terminal emulators known to pass OSC 52 through.
const OSC52_SUPPORTED_TERM_PROGRAMS = [
	"iTerm.app",
	"WezTerm",
	"ghostty",
	"vscode",
	"Hyper",
];

// $TERM values that advertise OSC 52 support. Plain "xterm" is included
// deliberately: the real xterm supports OSC 52 (the sequence originates
// there), and modern emulators use xterm-* variants.
const OSC52_SUPPORTED_TERM_RE = /xterm|kitty|alacritty|foot/;

// Rough ceiling for an OSC 52 payload before terminals start dropping it.
// Mirrors the limit pi itself uses internally.
const MAX_OSC52_ENCODED_LENGTH = 100_000;

/**
 * Heuristic for whether the host terminal is likely to accept OSC 52
 * clipboard writes. When this returns false we fall back to the legacy
 * native clipboard (clipboardy).
 */
function isOsc52LikelySupported(): boolean {
	const env = process.env;

	const term = env.TERM || "";
	const termProgram = env.TERM_PROGRAM || "";

	// Remote sessions (SSH/MOSH): the native clipboard on the remote host is
	// useless, and OSC 52 is the only mechanism that reaches the client
	// terminal. Mirrors pi's own remote-session check.
	if (env.SSH_CONNECTION || env.SSH_CLIENT || env.MOSH_CONNECTION) {
		return true;
	}

	// Inside tmux or GNU screen: tmux forwards a bare OSC 52 via its
	// set-clipboard option (default on/external since tmux 3.2), and screen
	// forwards it when wrapped in a DCS passthrough (see emitOsc52). Support
	// then depends on the outer terminal, so treat these as supported.
	if (env.TMUX || env.STY) return true;

	if (OSC52_SUPPORTED_TERM_PROGRAMS.includes(termProgram)) return true;
	if (OSC52_SUPPORTED_TERM_RE.test(term)) return true;

	// Windows Terminal.
	if (env.WT_SESSION) return true;

	// Multiplexers also advertise screen-* / tmux-* via $TERM.
	if (term.startsWith("screen") || term.startsWith("tmux")) return true;

	return false;
}

/**
 * Emit an OSC 52 sequence for the given text on stdout.
 *
 * Inside tmux the bare sequence is emitted as-is: tmux forwards OSC 52 to
 * the outer terminal through its set-clipboard option (external/on by
 * default), which is what Neovim does. (The alternative `\x1bPtmux;…\x1b\\`
 * DCS passthrough wrapper is silently dropped unless tmux is started with
 * `allow-passthrough on`, which is off by default since tmux 3.3.)
 *
 * Inside GNU screen a bare OSC 52 is consumed by screen and never reaches
 * the outer terminal, so the sequence is wrapped in a DCS passthrough
 * (`ESC P … ESC \`).
 */
function emitOsc52(text: string): void {
	const base64 = Buffer.from(text, "utf8").toString("base64");
	const sequence = process.env.STY
		? `\x1bP\x1b]52;c;${base64}\x07\x1b\\`
		: `\x1b]52;c;${base64}\x07`;
	process.stdout.write(sequence);
}

/**
 * Copy text to the clipboard, preferring OSC 52 (works over SSH and on
 * Wayland, where native clipboard access often fails) and preserving the
 * legacy native clipboard as the fallback.
 *
 * Oversized payloads are routed to the native clipboard and never fall
 * back to OSC 52: terminals drop OSC 52 sequences beyond the size limit.
 */
function copyToClipboard(text: string): void {
	// Exact base64 length: 4 characters per 3 input bytes.
	const fitsInOsc52 =
		4 * Math.ceil(Buffer.byteLength(text, "utf8") / 3) <=
		MAX_OSC52_ENCODED_LENGTH;

	if (fitsInOsc52 && isOsc52LikelySupported()) {
		emitOsc52(text);
		return;
	}

	try {
		clipboard.writeSync(text);
	} catch {
		// Last resort: emit OSC 52 anyway, in case the support heuristic was
		// wrong about the terminal. Oversized payloads are excluded — the
		// size limit exists precisely because terminals drop them.
		if (fitsInOsc52) {
			emitOsc52(text);
		}
	}
}

const CODE_BLOCK_RE = /^```[^\n]*\n([\s\S]*?)\n```[ \t]*$/gm;

function extractCodeBlocks(text: string): string[] {
	return [...text.matchAll(CODE_BLOCK_RE)]
		.map((match) => match[1])
		.filter((block) => block.length > 0);
}

function extractFirstCodeBlock(text: string): string | null {
	return extractCodeBlocks(text)[0] ?? null;
}

function handleCopyClear(ctx: ExtensionContext): void {
	const currentPrompt = ctx.ui.getEditorText();
	if (currentPrompt.trim().length > 0) {
		copyToClipboard(currentPrompt);
		ctx.ui.setEditorText("");
		ctx.ui.notify("Prompt copied to clipboard & cleared!", "info");
	}
}

function getMessageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((item) => {
			if (typeof item !== "object" || item === null) return [];
			const { type, text } = item as { type?: string; text?: string };
			return type === "text" && typeof text === "string" ? [text] : [];
		})
		.join("");
}

/** Last assistant response text, falling back to the current editor text. */
function getLastAssistantText(ctx: ExtensionContext): string {
	const entries = ctx.sessionManager.getEntries();
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry.type !== "message") continue;
		const msg = entry.message as { role?: string; content?: unknown };
		if (msg.role === "assistant") {
			return getMessageText(msg.content);
		}
	}
	return ctx.ui.getEditorText();
}

function handleCopyCode(ctx: ExtensionContext): void {
	const code = extractFirstCodeBlock(getLastAssistantText(ctx));
	if (code !== null) {
		copyToClipboard(code);
		ctx.ui.notify("First code block copied to clipboard!", "info");
	} else {
		ctx.ui.notify("No fenced code block found in the prompt.", "warning");
	}
}

function handleCopyCodeAll(ctx: ExtensionContext): void {
	const blocks = extractCodeBlocks(getLastAssistantText(ctx));
	if (blocks.length > 0) {
		copyToClipboard(blocks.join("\n\n\n"));
		ctx.ui.notify(`${blocks.length} code blocks copied to clipboard!`, "info");
	} else {
		ctx.ui.notify("No fenced code blocks found in the prompt.", "warning");
	}
}

/** Editor text reduced to a single-line id that is clean in JSON and in the picker. */
function sanitizePrompt(text: string): string {
	return text
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.replace(/["\\]/g, "'")
		.replace(/\s+/g, " ")
		.trim();
}

function handleSavePrompt(ctx: ExtensionContext): void {
	const prompt = sanitizePrompt(ctx.ui.getEditorText());
	if (prompt.length === 0) return;

	const path = join(getAgentDir(), "keybindings.json");
	let bindings: Record<string, unknown> = {};
	if (existsSync(path)) {
		try {
			const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
			if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
			bindings = parsed as Record<string, unknown>;
		} catch {
			ctx.ui.notify("keybindings.json is not a JSON object", "warning");
			return;
		}
	}

	const id = `${SUBMIT_PREFIX}${prompt}`;
	if (Object.hasOwn(bindings, id)) {
		ctx.ui.notify("Prompt is already in the picker", "info");
		return;
	}

	mkdirSync(dirname(path), { recursive: true });
	bindings[id] = "";
	writeFileSync(path, `${JSON.stringify(bindings, null, 2)}\n`, "utf-8");
	ctx.ui.notify("Prompt added to the picker", "info");
}

/** Tool call line: name plus the short scalar arguments, never file payloads. */
function renderToolCall(name: string, args: unknown): string {
	const parts: string[] = [];
	if (typeof args === "object" && args !== null) {
		for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
			if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
				continue;
			}
			const scalar = String(value).replace(/\s+/g, " ");
			if (scalar.length > 80) continue;
			parts.push(`${key}=${scalar}`);
		}
	}
	const argsText = parts.join(" ");
	return argsText ? `> **${name}** ${argsText}` : `> **${name}**`;
}

function renderAssistantContent(content: unknown): string {
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const item of content) {
		if (typeof item !== "object" || item === null) continue;
		const block = item as {
			type?: string;
			text?: string;
			thinking?: string;
			name?: string;
			arguments?: unknown;
		};
		if (block.type === "thinking" && block.thinking) {
			parts.push(`#### thinking\n\n${block.thinking.trim()}`);
		} else if (block.type === "text" && block.text) {
			parts.push(block.text.trim());
		} else if (block.type === "toolCall" && block.name) {
			parts.push(renderToolCall(block.name, block.arguments));
		}
	}
	return parts.join("\n\n");
}

function renderEntry(entry: SessionEntry): string {
	if (entry.type === "compaction") return `## compaction summary\n\n${entry.summary.trim()}`;
	if (entry.type === "branch_summary") return `## branch summary\n\n${entry.summary.trim()}`;
	if (entry.type !== "message") return "";
	const message = entry.message as { role?: string; content?: unknown; command?: string };
	switch (message.role) {
		case "user": {
			const text = getMessageText(message.content).trim();
			return text ? `## user\n\n${text}` : "";
		}
		case "assistant": {
			const text = renderAssistantContent(message.content);
			return text ? `## assistant\n\n${text}` : "";
		}
		case "bashExecution": {
			const command = String(message.command ?? "").trim();
			return command ? `> $ ${command}` : "";
		}
		default:
			return "";
	}
}

function renderTranscript(ctx: ExtensionContext, entries: SessionEntry[]): string {
	const header = [
		"# Session dump",
		"",
		`- dumped: ${new Date().toISOString()}`,
		`- session: ${ctx.sessionManager.getSessionId()}`,
		`- cwd: ${ctx.cwd}`,
		`- entries: ${entries.length}`,
	].join("\n");
	const body = entries
		.map(renderEntry)
		.filter((block) => block.length > 0)
		.join("\n\n");
	return `${header}\n\n${body}\n`;
}

function handleDumpSession(ctx: ExtensionContext): void {
	const entries = ctx.sessionManager.getEntries();
	if (!entries.some((entry) => entry.type === "message")) {
		ctx.ui.notify("Nothing to dump yet", "info");
		return;
	}
	const path = join(ctx.cwd, DUMP_FILE);
	writeFileSync(path, renderTranscript(ctx, entries), "utf-8");
	ctx.ui.notify(`Conversation dumped to ${path}`, "info");
}

interface Action {
	/** Command id as written in keybindings.json, e.g. "actions::copy". */
	id: string;
	/** Picker entry. */
	label: string;
	/** Bound shortcut, shown in the picker next to the label. */
	key?: KeyId;
	/** Whether the action can run against the current editor and session state. */
	available(ctx: ExtensionContext): boolean;
	run(ctx: ExtensionContext): void | Promise<void>;
}

function buildActions(pi: ExtensionAPI, bindings: Binding[]): Action[] {
	const boundKey = (id: string) =>
		bindings.find((binding) => binding.id === id)?.key;
	const hasCodeBlocks = (ctx: ExtensionContext) =>
		extractCodeBlocks(getLastAssistantText(ctx)).length > 0;

	const actions: Action[] = [
		{
			id: `${ACTIONS_PREFIX}copy`,
			label: "Copy prompt & clear",
			key: boundKey(`${ACTIONS_PREFIX}copy`),
			available: (ctx) => ctx.ui.getEditorText().trim().length > 0,
			run: handleCopyClear,
		},
		{
			id: `${ACTIONS_PREFIX}copy-code`,
			label: "Copy first code block",
			key: boundKey(`${ACTIONS_PREFIX}copy-code`),
			available: hasCodeBlocks,
			run: handleCopyCode,
		},
		{
			id: `${ACTIONS_PREFIX}copy-code-all`,
			label: "Copy all code blocks",
			key: boundKey(`${ACTIONS_PREFIX}copy-code-all`),
			available: hasCodeBlocks,
			run: handleCopyCodeAll,
		},
		{
			id: `${ACTIONS_PREFIX}save`,
			label: "Save prompt to the picker",
			key: boundKey(`${ACTIONS_PREFIX}save`),
			available: (ctx) => ctx.ui.getEditorText().trim().length > 0,
			run: handleSavePrompt,
		},
		{
			id: `${ACTIONS_PREFIX}dump`,
			label: `Dump conversation to ${DUMP_FILE}`,
			key: boundKey(`${ACTIONS_PREFIX}dump`),
			available: (ctx) => ctx.sessionManager.getEntries().some((entry) => entry.type === "message"),
			run: handleDumpSession,
		},
	];

	for (const { id, key, payload } of bindings) {
		if (!payload) continue;
		actions.push({
			id,
			label: `Submit: ${payload}`,
			key,
			available: () => true,
			run: () => pi.sendUserMessage(payload),
		});
	}

	return actions;
}

/** Picker over every action that can run right now. */
function buildPicker(allActions: () => Action[]): Action {
	return {
		id: PICK_ID,
		label: "Pick an action",
		available: () => true,
		run: async (ctx) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("actions: the picker needs an interactive session", "warning");
				return;
			}
			const available = allActions().filter((action) => action.available(ctx));
			if (available.length === 0) {
				ctx.ui.notify("actions: nothing to do right now", "warning");
				return;
			}
			const labels = available.map((action) =>
				action.key ? `${action.label} (${action.key})` : action.label,
			);
			const choice = await ctx.ui.select("actions", labels);
			if (choice === undefined) return;
			const picked = available[labels.indexOf(choice)];
			if (picked) await picked.run(ctx);
		},
	};
}

export default function activate(pi: ExtensionAPI) {
	const bindings = resolveBindings();
	const actions = buildActions(pi, bindings);
	const picker = buildPicker(() => buildActions(pi, resolveBindings()));
	const byId = new Map(actions.map((action) => [action.id, action]));

	for (const { id, key } of bindings) {
		const action = id === PICK_ID ? picker : byId.get(id);
		if (!action) continue;
		pi.registerShortcut(key, {
			description: action.label,
			handler: (ctx) => action.run(ctx),
		});
	}

	pi.registerCommand("actions", {
		description: "Pick an action",
		handler: async (_args, ctx) => {
			await picker.run(ctx);
		},
	});
}
