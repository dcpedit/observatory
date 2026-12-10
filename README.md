# project-hub

A Claude Code mod with two parts:

- **Projects pane.** A panel beside the chat that lists your projects and their sessions, shows which are running or waiting on you, and opens or starts sessions.
- **Session Map.** A separate window that draws every project, session, prompt and tool call as a live 3D map you zoom through.

Built for the Claude desktop app on macOS. The pane also draws in the terminal; the map needs a desktop.

## Requirements

- macOS with the Claude desktop app (session records are read from its data folder)
- Node.js, for the map's companion server
- Google Chrome is optional: with it the map opens in a window of its own, without it in a browser tab

## Loading the mod

Point Claude Code at this folder:

```bash
claude --plugin-dir /path/to/claude-mod
```

Or name the folder in `CLAUDE_CODE_PLUGIN_DIRS`.

## Projects pane

Opens with the session. `/projects` shows or hides it.

- Find a project by typing; matching is fuzzy on name and path.
- Expand a project to see its sessions, open one, or start a new one.
- Add an existing folder, or create a new folder and start a session in it.
- **Recent** lists sessions that finished or are waiting on you, until you clear them.
- **Running** lists sessions at work in other windows.

## Session Map

Type `/map`, or click the map icon in the pane's header. Nothing is started until you do.

### The four layers

You zoom from one into the next.

| Layer | Shows | Arranged as |
| --- | --- | --- |
| 1. Projects | Every project, a cluster each | Active projects at the centre, idle ones further out the longer they have gone unused |
| 2. Sessions | One project's sessions | A spiral: anything at work in the middle, then newest to oldest winding out |
| 3. Prompts | One session's prompts, chained in order | An upright helix: newest at the top, older ones winding down |
| 4. Calls | The agents and tool calls one prompt set off, and what Claude said along the way, ending in its reply | A serpent: the latest step is the head. Each agent grows a smaller serpent of its own |

Each layer shows only its own labels. Where you are is in the breadcrumb at the top.

A strip under the header lists every session that is running or waiting on you, whichever layer you are on. Click one and the view flies straight to that session's newest prompt.

### Getting around

| Do this | To |
| --- | --- |
| Click a cluster, dot or label | Go into it |
| Click a session in the **ACTIVE** strip | Fly to its newest prompt, from anywhere |
| Scroll in over something | Go into it. One scroll gesture opens one layer |
| Scroll out, press Esc, or click the breadcrumb | Go back up |
| Drag | Turn the view |
| Click a call (layer 4), on the map or in the log | Open it: the full command or path and what it returned |
| Enter, or the button by the prompt line | Open the session in Claude |
| Double-click a session | Open it in Claude |
| **New session +** (layer 2) | Start a session in that project |

### Reading it

- **Green** is running and pulses. **Amber** is waiting on you. Idle sessions take their project's colour.
- On layer 1, a project with an active session wears a ring in that colour.
- On layer 4, colour is the kind of call: read, write, shell, agent, web, MCP, other. White is something Claude said: a note between calls, or the reply that ends the turn. Red is a failed call. A ring means it is running.
- A prompt Claude answered without using any tools shows its reply alone, and reads `answered` on the prompts layer.
- The serpent's head is ringed and labelled `LATEST`, its tail `FIRST`, and the body tapers from head to tail.
- A drifting cloud labelled `thinking…` means the turn is under way and no call is running. When the next call arrives, the cloud's particles are drawn into it as it forms, and a new cloud gathers for the next thought.
- Nothing is placed instantly. New projects, sessions, prompts and calls grow in, and their neighbours shift to make room.

The panels under the map follow the layer: tool-call activity and a list of projects or sessions on layers 1 and 2, a live call log and the list of prompts or agents on layers 3 and 4.

## How it works

```
mod ──POST /state, /event──▶ server ──SSE──▶ map window
                             server ◀──reads── session transcripts
map window ──POST /open, /new──▶ server ──claude:// link──▶ desktop app
```

- The mod (`hooks/`) finds sessions from the desktop app's records and pushes the list to the server every ten seconds, plus the name of each tool it calls.
- The server (`companion/server.mjs`) is a small Node process with no dependencies. The mod starts it on demand, detached, and it exits by itself after 30 idle minutes.
- When you zoom into a session, the server reads that session's transcript and follows it as it grows. That is how the map shows prompts and calls for any session, including ones without the mod loaded and work done before the map was opened.
- The window (`companion/map.html`) is one HTML file: WebGL for the map, plain DOM for the panels.

A mod's pane can only draw the elements Claude Code provides, with no canvas, which is why the map is a separate window.

### What stays on your machine

Everything. The server listens on `127.0.0.1` only.

- Every write to the server needs a token. The server writes it to `~/.claude/project-hub-map/server.json` (readable only by you); the mod reads it from disk and the page has it inlined.
- The server rejects requests whose `Host` is not its own, so a web page cannot reach it by pointing its own name at your machine.
- The mod sends session titles, project paths, status and tool names. It never sends prompt text.
- Transcripts are read by the server directly, so prompt text, tool inputs and the first lines of tool output appear in the map window.
- The window can ask for two things: open a session, or start a new one in a project the mod reported. Session ids and project paths are checked before a link is opened.

### Limits

- The 60 most recent projects are drawn, and the 60 most recent sessions of each.
- A long transcript is read from its last 32 MB. Calls from before that are grouped under one prompt, "(earlier in this session)".
- An opened call shows up to 900 characters of its input and 12 lines of its output.
- The activity panel on layers 1 and 2 only hears sessions that have the mod loaded.

## Trying the map without the mod

```bash
node companion/server.mjs --demo --open
```

This serves made-up projects with sessions that keep working, on port 47615.

Server options: `--port <n>` (or `SESSION_MAP_PORT`), `--data <dir>` for where `server.json` goes, `--demo`, `--open`.

## Development

```
.claude-plugin/plugin.json   manifest
hooks/register.tsx           the mod: events, commands, the pane
hooks/rich.tsx               the pane as the desktop app draws it
hooks/data.ts                parsing session records and transcripts (no engine calls)
hooks/companion.ts           starting the map server and pushing to it
types/index.d.ts             the contract for what the mod keeps in state
companion/server.mjs         the map's server
companion/map.html           the map window
tests/pane.test.tsx          pane tests
```

```bash
npx -p typescript tsc -p . --noEmit
```

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

Known issues:

- The three pane tests fail. The test kit refuses a `Box` inside a `Button` on the desktop surface, which the header's icon buttons use.
- `claude plugin validate` warns that `timeoutMs` is not a fetch option, though the project's own type-check accepts it.
- There is no licence file yet.

`.claude/launch.json` holds a preview configuration that runs the demo server on port 47616.

## Credits

The transcript status logic in `hooks/data.ts` is adapted from [sessions-panel-mod](https://github.com/wendyyyanto/sessions-panel-mod) (MIT).
