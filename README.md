# pi-actions

A [Pi](https://pi.dev) extension that binds keyboard shortcuts to editor actions:

- **Copy + clear** the current prompt to the system clipboard (key `actions::copy`).
- **Copy code** — copies the content of the first fenced code block from the **last assistant response** to the clipboard (key `actions::copy-code`).
- **Copy code all** — copies all fenced code blocks from the **last assistant response**, joined by triple newlines (key `actions::copy-code-all`).
- **Pick** — opens a menu of every action that can run right now, each labelled with its shortcut (key `actions::pick`, also available as `/actions`).
- **Submit** an arbitrary text payload to the agent as a user message (id `actions::submit::<text>`)

## Install

### From GitHub

```bash
pi install git:github.com/Squirreljetpack/pi-actions
```

## Usage

While typing in Pi's input editor, press one of the configured shortcuts:

- **`actions::copy`** — Copies the current prompt to the clipboard and clears the editor.
- **`actions::copy-code`** — Copies the first fenced code block from the last assistant response.
- **`actions::copy-code-all`** — Copies all fenced code blocks from the last assistant response, joined by triple newline.
- **`actions::pick`** — Opens a picker listing the actions above plus every bound submit payload, each labelled with its shortcut. Actions that cannot run right now (empty prompt, no fenced code block in the last assistant response) are left out. The picker is also on the command menu as `/actions`, so it works without a keybinding.
- **`actions::submit::<text>`** — Submits `<text>` to the agent as a user message, e.g. `"actions::submit::run the tests": "alt+t"`.

## Configuration

Global keybindings: `~/.pi/agent/keybindings.json`
Project keybindings: `.pi/keybindings.json` (overrides global)

Pi-actions only processes entries with the `actions::` prefix:

```json
{
  "actions::copy": "ctrl+x",
  "actions::pick": "alt+p",
  "actions::copy-code": "alt+x",
  "actions::submit::run the tests": "alt+t",
  "app.models.clearAll": "ctrl+u"
}
```

Any `actions::` id that is not one of the actions above and carries no `submit::`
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
