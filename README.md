# pi-copy-clear

A [Pi](https://pi.dev) extension that binds keyboard shortcuts to editor actions:

- **Copy + clear** the current prompt to the system clipboard (special `"copy-clear"` action).
- **Submit** an arbitrary text payload to the agent as a user message

## Default bindings

| Shortcut | Action |
|----------|--------|
| `Ctrl+X` | Copies the current prompt to the clipboard and clears the editor |

## Install

### From GitHub

```bash
pi install git:github.com/Squirreljetpack/pi-copy-clear
```

## Usage

While typing in Pi's input editor, press one of the configured shortcuts:

- **Ctrl+X** — Copies the entire current prompt to your system clipboard and clears the editor. Only acts when the editor has text; a brief notification confirms the action.
- Any other configured shortcut — Submits its `text` payload to the agent as a user message.

## Configuration

Global settings: `~/.pi/agent/settings.json`
Project settings: `.pi/settings.json` (overrides global)

```json
{
  "pi-copy-clear": {
    "bindings": [
      { "key": "ctrl+x", "text": "copy-clear" },
      { "key": "ctrl+l", "text": "look at the failing tests and propose a fix" }
    ]
  }
}
```


> [!NOTE]
> This cannot submit slash commands.

## Development

```bash
npm install
npm run typecheck
```

## License

MIT
