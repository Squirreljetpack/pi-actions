import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import clipboard from "clipboardy";

const COPY_CLEAR_PREFIX = "copy-clear::";

interface Binding {
	key: KeyId;
	command: string;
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
	const all = loadKeybindings();
	return Object.entries(all)
		.filter(([key]) => key.startsWith(COPY_CLEAR_PREFIX))
		.map(([command, key]) => ({ key: key as KeyId, command }));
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

function makeSubmitHandler(pi: ExtensionAPI, text: string): () => void {
	return () => {
		pi.sendUserMessage(text);
	};
}

export default function activate(pi: ExtensionAPI) {
	const bindings = resolveBindings();

	for (const { key, command } of bindings) {
		if (command === `${COPY_CLEAR_PREFIX}copy`) {
			pi.registerShortcut(key, {
				description:
					"Copy the current input prompt to the clipboard and clear it.",
				handler: handleCopyClear,
			});
		} else if (command === `${COPY_CLEAR_PREFIX}copy-code`) {
			pi.registerShortcut(key, {
				description: "Copy the first fenced code block to the clipboard.",
				handler: handleCopyCode,
			});
		} else if (command === `${COPY_CLEAR_PREFIX}copy-code-all`) {
			pi.registerShortcut(key, {
				description:
					"Copy all fenced code blocks to the clipboard, joined by triple newline.",
				handler: handleCopyCodeAll,
			});
		} else {
			// For any other copy-clear:: entry, submit the payload text.
			const payload = command.slice(COPY_CLEAR_PREFIX.length);
			pi.registerShortcut(key, {
				description: `Submit "${payload}" to the agent.`,
				handler: makeSubmitHandler(pi, payload),
			});
		}
	}
}
