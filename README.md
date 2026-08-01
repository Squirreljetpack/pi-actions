# pi-copy-clear

A [Pi](https://pi.dev) extension that binds keyboard shortcuts to editor actions:

- **Copy + clear** the current prompt to the system clipboard (key `copy-clear::copy`).
- **Copy code** — copies the content of the first fenced code block from the **last assistant response** to the clipboard (key `copy-clear::copy-code`).
- **Copy code all** — copies all fenced code blocks from the **last assistant response**, joined by triple newlines (key `copy-clear::copy-code-all`).
- **Submit** an arbitrary text payload to the agent as a user message (any other `copy-clear::*` binding)

## Install

### From GitHub

```bash
pi install git:github.com/Squirreljetpack/pi-copy-clear
```

## Usage

While typing in Pi's input editor, press one of the configured shortcuts:

- **`copy-clear::copy`** — Copies the current prompt to the clipboard and clears the editor.
- **`copy-clear::copy-code`** — Copies the first fenced code block from the last assistant response.
- **`copy-clear::copy-code-all`** — Copies all fenced code blocks from the last assistant response, joined by triple newline.
- Any other `copy-clear::*` binding — Submits its payload text to the agent as a user message.

## Configuration

Global keybindings: `~/.pi/agent/keybindings.json`
Project keybindings: `.pi/keybindings.json` (overrides global)

Pi-copy-clear only processes entries with the `copy-clear::` prefix:

```json
{
  "copy-clear::copy": "ctrl+x",
  "copy-clear::copy-code": "alt+x",
  "app.models.clearAll": "ctrl+shift+x",
  "app.message.copy": "ctrl+shift+x"
}
```

> [!NOTE]
> This extension cannot submit slash commands.

## Clipboard method

Copy actions prefer **OSC 52** (the escape-sequence clipboard), which works over SSH and on Wayland where native clipboard access often fails. Inside **tmux** the bare sequence is used — tmux forwards it via its `set-clipboard` option (default on/external) — while inside **GNU screen** it is wrapped in a DCS passthrough that screen forwards to the outer terminal. When the host terminal doesn't look like it supports OSC 52 (checked via `$TERM`, `$TERM_PROGRAM`, `$WT_SESSION`, `$TMUX`, `$STY`, and remote-session vars `$SSH_CONNECTION`/`$SSH_CLIENT`/`$MOSH_CONNECTION`), the extension falls back to the legacy native clipboard (`clipboardy`).

## Development

```bash
npm install
npm run typecheck
```

## License

MIT
