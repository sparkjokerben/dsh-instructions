# @gooftoken/dsh-instructions

DeepSeek Harness Web plugin: a **User instructions & system prompt** tab in the
conversation view bar. It lists and edits the instruction files DSH loads for
the current session and shows the current session's committed system prompt.

## Features

- Lists every instruction file DSH loads for the current session: `AGENTS.md`
  and `CLAUDE.md` (plus `*.local.md` overlays) from the project root to the
  current directory, `$DSH_HOME/AGENTS.md`, and `$DSH_AGENTS_HOME/AGENTS.md`.
- Sidebar order puts workspace files first, then the DSH home file, then the
  shared agents home file. Workspace paths are shown in full.
- Markdown preview by default; click **Edit** to switch to the editor.
  `Ctrl+S` / `Cmd+S` saves, and `Tab` inserts two spaces.
- Saves are version-checked atomic writes: an external edit returns a conflict
  instead of being overwritten. Missing `AGENTS.md` files at allowed scopes can
  be created directly. Saved changes apply from the next message.
- Shows the workspace path (click to open it in the file manager), the 64 KiB
  per-chain instruction budget, and the current session's system prompt.
- Chinese and English UI, following the DSH locale setting.

## System prompt

The **System prompt** entry at the bottom of the sidebar is read-only. It reads
the committed `system/message` nodes on the current model surface through
DSH's `sessionQuery.readSurface`, so compaction and rebuilt prompts are
reflected automatically on refresh. It does not edit the prompt or change the
session. If the current installation has no `sessionQuery` service, the
instruction-file features still work and the system prompt pane reports that
it is unavailable.

## Install

Install the bundle from **Plugins > Add plugin**, or with:

```sh
dsh plugin --profile web add @gooftoken/dsh-instructions
```

This plugin replaces the tab previously provided by `dsh-agents-md`. Disable or
remove `dsh-agents-md` to avoid showing two similar tabs.

## Limitations

- File discovery covers the local project chain of the current session
  directory and the two local user-global instruction homes. Dynamic nested
  files discovered after tool calls and files on a separate execution host are
  not listed.
- Files are not watched. Refresh after an external edit; a dirty file switch or
  reload asks for confirmation. The top **Refresh** button reloads a clean
  selected file, the file list, and the system prompt; unsaved edits are kept.
- Unsaved edits survive switching tabs or sessions within the current page and
  are restored when the same file is opened again. They are discarded on page
  reload, or by cancelling or confirming a discard.
- Edits to instruction files apply from the next message. The system prompt
  pane shows the committed prompt and refreshes on demand.
- Single instruction files are limited to 1 MiB; request bodies are limited to
  2 MiB. Writing a symlinked instruction path replaces the symlink with a
  regular file.
- The 64 KiB budget is display-only and applies separately to the user-global
  and project chains; this plugin never truncates files.

## Development

```sh
npm install
npm run test:run
npm run test:dist
```

## License

MIT. Based on the feature set of
[`dsh-agents-md`](https://github.com/Sillykjs/dsh-agents-md) by Sillykjs.
