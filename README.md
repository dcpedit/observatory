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

The map is a universe. You zoom from one scale into the next, and everything you can click is something real.

| Layer | What you see | What it is | Arranged as |
| --- | --- | --- | --- |
| 1. Universe | Galaxies | Every project | Projects in use at the centre, idle ones further out the longer they have gone unused |
| 2. Galaxy | Stars | One project's sessions | A spiral: anything at work in the middle, then newest to oldest winding out |
| 3. Solar system | Planets round a sun | One session's prompts | The newest prompt on the innermost orbit, each older one an orbit further out |
| 4. Planet | Outposts on a planet, satellites round it | The agents and tool calls one prompt set off, what Claude said along the way, and its reply | An outpost for each call, along a route that winds round the globe from the first call to the newest. An agent is a launch pad on that route, and its own calls are a string of satellites in orbit above it |

Each layer shows only its own labels. Where you are is in the breadcrumb at the top.

A strip under the header lists every session that is running or waiting on you, whichever layer you are on. Click one and the view flies straight to that session's newest prompt.

### Getting around

| Do this | To |
| --- | --- |
| Hover a galaxy, star, planet or label | Four corners mark what a click would pick |
| Click it | Mark it: a gunsight ring locks on, and its name stays up. Click empty space or press Esc to let go |
| Double-click it | Go into it |
| Click a session in the **ACTIVE** strip | Fly to its newest prompt, from anywhere |
| Scroll in | Go into what you have marked, or else what is nearest the middle of the view. Where the pointer is makes no difference. One scroll gesture opens one layer |
| Scroll out, press Esc, or click the breadcrumb | Go back up |
| Drag | Turn the view. On layer 4 this turns the planet, bringing the far side into sight |
| Click an outpost or satellite (layer 4), on the map or in the log | Open its call: the full command or path and what it returned |
| Enter, or the button by the prompt line | Open the session in Claude: the star you have marked, or else the one you are in |
| **New session +** (layer 2) | Start a session in that project |
| **classic**, top right | Switch to the first map (dots and lines), which is still at `/classic` |

### Reading it

- **Green** is running and pulses. **Amber** is waiting on you. Nothing idle pulses.
- **Galaxies.** One with a session at work has a core that burns green (or amber) and beats, and wears a thin ring.
- **Stars.** A session at work burns in its state's colour. The rest run from white-hot (the newest in its galaxy) to a dull orange ember (the oldest).
- **Planets.** Size is how much work the prompt took. A prompt answered with no tools is a bare rock and reads `answered`. A few calls make a small world of sea, desert or ice; a lot make a gas giant with rings. A prompt with a failed call is scorched, with rivers of fire. Each agent the prompt sent out is a moon. A planet being worked on glows green.
- **Outposts and satellites.** An outpost is a low six-sided colony: a glass dome, three small domes round it, a light at each corner. A satellite has blue solar panels. Colour is the kind of call: read, write, shell, agent, web, MCP, other. A white beacon hanging over the ground is something Claude said (a note between calls, or the reply that ends the turn). The only line from a satellite down to the ground is the tether to its agent's launch pad. Red is a failed call. A running call has its beacon lit and wears a ring.
- The newest outpost is ringed and labelled `LATEST`, the first is labelled `FIRST`, and the route between outposts is drawn bolder than the line joining a string of satellites to its pad. Nothing on the ground moves: the globe turns a step with each new outpost so the newest faces you. Whatever is behind the planet has no label until you turn it into view.
- A survey marker labelled `thinking…`, rings of light turning on the ground with sparks climbing over them, means the turn is under way and no call is running. It sits where the next outpost will stand. When the call arrives the outpost rises there and the light is drawn into it, and the next thought marks a new site.
- Nothing is placed instantly. New galaxies, stars, planets, outposts and satellites grow in, and their neighbours shift to make room.
- Once you are inside a galaxy, the others are scenery: no labels, and nothing happens when you point at or click them.
- The nebula, the far stars, each galaxy's dust and the motes you fly past are scenery. They carry no information.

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
- The window is `companion/space.html` with two scripts beside it: `space/main.js` decides where everything is and what it means, and `space/scene.js` draws it with [three.js](https://threejs.org) (bloom, procedural planets, instanced models). The labels are a 2D canvas over the top and the panels are plain DOM.
- three.js is copied into `companion/vendor/three` and served by the map's own server, so the window still loads nothing from the internet.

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
- The map needs WebGL 2 and uses more GPU than the classic map. It draws at half rate when nothing is happening, stops while the window is hidden, and lowers its resolution on a machine that cannot keep up.
- Planets creep along their orbits, so a label in a solar system does not stay in one spot for ever.

## Trying the map without the mod

```bash
node companion/server.mjs --demo --open
```

This serves made-up projects with sessions that keep working, on port 47615. In the map window's console, `window.__map` exposes `go`, `jumpTo` and `state()` for moving between layers and inspecting what is drawn.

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
companion/space.html         the map window
companion/space/main.js      the map: layout, camera, labels, panels, live data
companion/space/scene.js     the scenery: sky, galaxies, sun, planets, outposts, satellites
companion/space/util.js      small math shared by the two
companion/vendor/three/      three.js 0.187 (MIT), only the files the map imports
companion/map.html           the classic map, served at /classic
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

The map is drawn with [three.js](https://threejs.org) (MIT); its licence is in `companion/vendor/three/LICENSE`.
