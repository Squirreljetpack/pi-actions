# pi-actions

A [Pi](https://pi.dev) extension that turns the editor and the last response into
keyboard actions, plus a picker that lists the ones you can use right now.

| id | what it does |
| --- | --- |
| `actions::copy` | Copy the prompt to the clipboard and clear the editor. |
| `actions::copy-code` | Copy the first fenced code block of the last assistant response. |
| `actions::copy-code-all` | Copy all fenced code blocks of the last assistant response, joined by triple newlines. |
| `actions::save` | Save the prompt as a picker entry (a keyless `actions::submit::` binding). |
| `actions::dump` | Write the whole conversation to `SESSION.md` in the working directory. |
| `actions::pick` | Open the picker. Also available as `/actions`. |
| `actions::submit::<text>` | Submit `<text>` to the agent as a message. |

## Install

```bash
pi install git:github.com/Squirreljetpack/pi-actions
```

## Usage

Bind ids in `~/.pi/agent/keybindings.json` (global) or `.pi/keybindings.json` (project):

```json
{
  "actions::copy": "ctrl+x",
  "actions::copy-code": "alt+x",
  "actions::pick": "alt+p"
}
```

- **`copy`** copies the editor text to the clipboard and clears the editor. It does nothing
  on an empty prompt.
- **`copy-code`** copies the first fenced code block of the last assistant response;
  **`copy-code-all`** copies every block.
- **`save`** writes the editor text to the global keybindings as
  `"actions::submit::<text>": ""` — see [Saved prompts](#saved-prompts). Control characters
  fold to spaces and `"`/`\` to `'`, so the id stays one clean line. Already-saved prompts
  are not added twice.
- **`dump`** renders the current session to `SESSION.md` — see [Session dump](#session-dump). It is
  hidden until the session has at least one message.
- **`pick`** opens a menu of every action that can run right now, each labelled with its
  key. Actions that cannot run (empty prompt, no code block in the last response) are left
  out. The picker reads `keybindings.json` on every open, so a freshly saved prompt is in
  the list without a reload.
- **`submit`** sends the payload after the prefix as a user message, e.g.
  `"actions::submit::run the tests": "alt+t"`.

## Saved prompts

Saving a prompt adds a keyless entry to the global keybindings:

```json
{
  "actions::submit::Plan this before writing code: ...": ""
}
```

Pi's own schema requires a real key and silently drops `""`, so nothing fires it — but
pi-actions reads the file itself, and the picker lists every `actions::submit::` entry with
its full text as the label. Prompts are single-line by construction: newlines are folded
and the id *is* the message, so multi-line text belongs in a skill or a bound payload.
Give a saved prompt a key later by replacing `""`.

## Session dump

`actions::dump` writes `SESSION.md` in the current directory, overwriting it on each run, so
the agent can `@SESSION.md` the conversation after compaction. It contains the user prompts,
assistant text, thinking blocks, one header line per tool call (`> **edit** path=file`),
compaction and branch summaries. Tool results, tool arguments beyond short scalars, and
extension entries are left out, which keeps the file readable as text.

## Configuration

Both keybinding files are read; project entries override global ones. Only ids starting with
`actions::` are considered, and an id without a `submit::` payload that matches no action is
ignored, so the picker is the only path to a keyless entry.

The picker and `/actions` are the same command, so the extension stays usable with no
bindings at all.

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
