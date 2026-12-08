# pi-copy-clear

A [Pi](https://pi.dev) extension that binds keyboard shortcuts to editor actions:

- **Copy + clear** the current prompt to the system clipboard (key `copy-clear::copy`).
- **Copy code** — copies the content of the first fenced code block from the **last assistant response** to the clipboard (key `copy-clear::copy-code`).
- **Copy code all** — copies all fenced code blocks from the **last assistant response**, joined by triple newlines (key `copy-clear::copy-code-all`).
- **Pick** — opens a menu of every action that can run right now, each labelled with its shortcut (key `copy-clear::pick`, also available as `/copy-clear`).
- **Submit** an arbitrary text payload to the agent as a user message (id `copy-clear::submit::<text>`)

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
- **`copy-clear::pick`** — Opens a picker listing the actions above plus every bound submit payload, each labelled with its shortcut. Actions that cannot run right now (empty prompt, no fenced code block in the last assistant response) are left out. The picker is also on the command menu as `/copy-clear`, so it works without a keybinding.
- **`copy-clear::submit::<text>`** — Submits `<text>` to the agent as a user message, e.g. `"copy-clear::submit::run the tests": "alt+t"`.

## Configuration

Global keybindings: `~/.pi/agent/keybindings.json`
Project keybindings: `.pi/keybindings.json` (overrides global)

Pi-copy-clear only processes entries with the `copy-clear::` prefix:

```json
{
  "copy-clear::copy": "ctrl+x",
  "copy-clear::pick": "alt+p",
  "copy-clear::copy-code": "alt+x",
  "copy-clear::submit::run the tests": "alt+t",
  "app.models.clearAll": "ctrl+u"
}
```

Any `copy-clear::` id that is not one of the actions above and carries no `submit::`
payload is ignored.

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
