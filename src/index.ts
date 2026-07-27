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
	text: string;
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
		.map(([text, key]) => ({ key: key as KeyId, text }));
}

const CODE_BLOCK_RE = /^```[^\n]*\n([\s\S]*?)\n```[ \t]*$/gm;

function extractFirstCodeBlock(text: string): string | null {
	const match = text.match(CODE_BLOCK_RE);
	return match?.[1] ?? null;
}

function extractAllCodeBlocks(text: string): string[] {
	const regex = new RegExp(CODE_BLOCK_RE.source, CODE_BLOCK_RE.flags);
	const blocks: string[] = [];
	let match;
	while ((match = regex.exec(text)) !== null) {
		blocks.push(match[1]);
	}
	return blocks;
}

function handleCopyClear(ctx: ExtensionContext): void {
	const currentPrompt = ctx.ui.getEditorText();
	if (currentPrompt.trim().length > 0) {
		clipboard.writeSync(currentPrompt);
		ctx.ui.setEditorText("");
		ctx.ui.notify("Prompt copied to clipboard & cleared!", "info");
	}
}

function getMessageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) {
		return content
			.filter(
				(item): item is { type: string; text?: string } =>
					typeof item === "object" && item !== null,
			)
			.filter((item) => item.type === "text" && typeof item.text === "string")
			.map((item) => item.text!)
			.join("");
	}
	return "";
}

function handleCopyCode(ctx: ExtensionContext): void {
	// Try the last assistant response first
	const entries = ctx.sessionManager.getEntries();
	let text: string | null = null;
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if ((entry as { type?: string }).type === "message") {
			const msg = (entry as { message?: { role?: string; content?: unknown } })
				.message;
			if (msg && msg.role === "assistant") {
				text = getMessageText(msg.content);
				break;
			}
		}
	}

	// Fall back to the current prompt if no assistant response found
	if (text === null) {
		text = ctx.ui.getEditorText();
	}

	const code = extractFirstCodeBlock(text);
	if (code !== null) {
		clipboard.writeSync(code);
		ctx.ui.notify("First code block copied to clipboard!", "info");
	} else {
		ctx.ui.notify("No fenced code block found in the prompt.", "warning");
	}
}

function handleCopyCodeAll(ctx: ExtensionContext): void {
	// Try the last assistant response first
	const entries = ctx.sessionManager.getEntries();
	let text: string | null = null;
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if ((entry as { type?: string }).type === "message") {
			const msg = (entry as { message?: { role?: string; content?: unknown } })
				.message;
			if (msg && msg.role === "assistant") {
				text = getMessageText(msg.content);
				break;
			}
		}
	}

	// Fall back to the current prompt if no assistant response found
	if (text === null) {
		text = ctx.ui.getEditorText();
	}

	const blocks = extractAllCodeBlocks(text);
	if (blocks.length > 0) {
		clipboard.writeSync(blocks.join("\n\n\n"));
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

	for (const { key, text } of bindings) {
		if (text === `${COPY_CLEAR_PREFIX}copy`) {
			pi.registerShortcut(key, {
				description:
					"Copy the current input prompt to the clipboard and clear it.",
				handler: handleCopyClear,
			});
		} else if (text === `${COPY_CLEAR_PREFIX}copy-code`) {
			pi.registerShortcut(key, {
				description: "Copy the first fenced code block to the clipboard.",
				handler: handleCopyCode,
			});
		} else if (text === `${COPY_CLEAR_PREFIX}copy-code-all`) {
			pi.registerShortcut(key, {
				description:
					"Copy all fenced code blocks to the clipboard, joined by triple newline.",
				handler: handleCopyCodeAll,
			});
		} else {
			// For any other copy-clear:: entry, submit the payload text.
			const payload = text.slice(COPY_CLEAR_PREFIX.length);
			pi.registerShortcut(key, {
				description: `Submit "${payload}" to the agent.`,
				handler: makeSubmitHandler(pi, payload),
			});
		}
	}
}
