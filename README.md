# Observatory

<img src="assets/observatory/observatory-128.png" width="64" alt="Observatory">

A Claude Code mod with two parts:

- **Observatory pane.** A panel beside the chat that lists your projects and their sessions, shows which are running or waiting on you, and opens or starts sessions.
- **Observatory map.** A separate window that draws every project, session, prompt and tool call as a live 3D map you zoom through.

Built for the Claude desktop app on macOS and Windows. The pane also draws in the terminal; the map needs a desktop.

[![Watch the Observatory showcase video](assets/screenshots/video-poster.jpg)](https://github.com/user-attachments/assets/c8e59c37-aa55-404b-acbd-b9e425e8cb42)
*Click the image to watch the 48-second showcase video.*

![The universe: every project as a galaxy](assets/screenshots/1-universe.jpg)

| | |
| --- | --- |
| ![A galaxy: one project's sessions as stars](assets/screenshots/2-galaxy.jpg) | ![A solar system: one session's prompts as planets](assets/screenshots/3-solar-system.jpg) |
| ![A planet: a finished prompt, with agent auroras](assets/screenshots/4-planet.jpg) | ![The surface: calls as city lights](assets/screenshots/5-surface.jpg) |

The screenshots show demo mode's made-up projects.

## Requirements

- macOS or Windows, with the Claude desktop app (session records are read from its data folder)
- Node.js, for the map's companion server
- A browser for the map. With Google Chrome it opens in a window of its own; on Windows, Microsoft Edge does the same when Chrome is not installed. Without either it opens in a browser tab

Linux is untested. The code knows where things usually are there (`~/.config/Claude`, `xdg-open`, `zenity` for the folder picker), so it may work; reports and fixes are welcome.

## Installing

At the prompt of a terminal session:

```
/plugin install observatory --marketplace dcpedit/observatory
```

Answer `y` to add the marketplace, then pick a scope. From a shell:

```bash
claude plugin install observatory --marketplace dcpedit/observatory
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `dcpedit/observatory`, then Add plugin.

### Running from a clone

To work on the mod, point Claude Code at your clone:

```bash
claude --plugin-dir /path/to/observatory
```

On Windows the path is spelled the Windows way, for example `claude --plugin-dir C:\Users\you\observatory`.

Or name the folder in `CLAUDE_CODE_PLUGIN_DIRS`. That is also how the desktop app loads a clone, since it takes no command-line options. On Windows, set it for your account:

```
setx CLAUDE_CODE_PLUGIN_DIRS "C:\Users\you\observatory"
```

Then quit Claude from its tray icon (closing the window leaves it running) and open it again. The pane opens with the next session. To stop loading the clone, delete the variable under Settings, System, About, Advanced system settings, Environment Variables, and restart Claude.

The mod used to be called project-hub. On its first start as Observatory it copies what project-hub kept (pinned folders, what you have read, where new folders go) into its own store.

## Observatory pane

![The Claude desktop app with the Observatory pane beside the chat and the Observatory bar above the message box, in demo mode](assets/screenshots/app.png)

Opens with the session. `/observatory`, or the Observatory button above the message box, shows or hides it. In the desktop app it is drawn in the map's console style: a night background, mono type, status tabs and numbered panels.

- The tabs count what is running, what needs you, and how many projects and sessions there are.
- **01 Recent** lists running sessions first, then ones that finished or are waiting on you, until you clear them. Unread ones are marked until you open them.
- **02 Projects** lists projects newest first, each with a meter of its sessions. Find one by typing; matching is fuzzy on name and path.
- Expand a project to see its sessions, open one, or start a new one.
- Add an existing folder, or create a new folder and start a session in it, from the icons in the top bar.
- `/observatory demo` shows made-up projects in place of yours. See [Demo mode](#demo-mode).
- The pane always draws dark. Text fields keep the app's own text color, so they sit on a light strip to stay readable.

## Observatory map

Type `/map`, or click the Observatory mark among the pane's top-bar icons. Nothing is started until you do.

### The four layers

The map is a universe. You zoom from one scale into the next, and everything you can click is something real.

| Layer | What you see | What it is | Arranged as |
| --- | --- | --- | --- |
| 1. Universe | Galaxies | Every project | Projects in use at the centre, idle ones further out the longer they have gone unused |
| 2. Galaxy | Stars | One project's sessions | Active sessions near the core, then newest to oldest toward the outskirts |
| 3. Solar system | Planets round a sun | One session's prompts | The newest prompt on the innermost orbit, each older one an orbit further out |
| 4. Planet | City lights and auroras | The agents and tool calls one prompt set off, what Claude said along the way, and its reply | A luminous path links calls in order. An agent's calls follow a ribbon of light above the surface |

Each layer shows only its own labels. Where you are is in the breadcrumb at the top.

A strip under the header lists every session that is running or waiting on you, whichever layer you are on. Click one and the view flies straight to that session's newest prompt.

### Getting around

| Do this | To |
| --- | --- |
| Hover a galaxy, star, planet or label | Four corners mark what a click would pick |
| Click it | Mark it: a gunsight ring locks on, and its name stays up. Click empty space or press Esc to let go |
| Double-click it | Go into it |
| Click a session in the **ACTIVE** strip | Fly to its newest prompt, from anywhere |
| Scroll in | Go into what you have marked, or else the most recent thing on this layer: the project last used, the session last run, the newest prompt. Where the pointer is makes no difference. One scroll gesture opens one layer |
| Scroll out, press Esc, or click the breadcrumb | Go back up |
| Drag | Turn the view. On layer 4 this turns the planet, bringing the far side into sight |
| Replay (layer 4) | Watch recorded activity in order. Pause, drag the timeline, change speed from 0.5× to 4×, or choose Exit to restore the full prompt |
| Click a light (layer 4), on the map or in the log | Open its call: the full command or path and what it returned |
| Enter, or the button by the prompt line | Open the session in Claude: the star you have marked, or else the one you are in |
| **New session +** (layer 2) | Start a session in that project |

### Reading it

- **Green** is running and pulses. **Amber** is waiting on you. Nothing idle pulses.
- **Galaxies.** Each project path determines a stable shape and star field across views and restarts. Look for open or tightly wound spirals, two-armed grand-design spirals, patchy (flocculent) spirals, smooth ellipticals and ringed disks. About 5% of projects have a diffuse central bar connecting two spiral arms. The opening view spaces galaxies apart on screen and dims older projects outside the main group. In the overview, active galaxies have a green or amber core and a thin matching ring. Inside the galaxy, the session stars show activity.
- **Stars.** A session at work burns in its state's colour. The rest run from blue-white for the newest to orange for the oldest.
- **Planets.** Each session and prompt ID pair seeds a world. Barren, terrestrial, desert, frozen, gas giant, volcanic, oceanic and exotic worlds have different terrain, palettes, atmospheres and weather. Terrain, tilt and rings stay consistent across restarts. Clouds drift and the planet grows as calls accumulate. A working planet glows green.
- **Rings and moons.** Rings and planets cast shadows on one another. In surface view, the parts of the rings that cross your view of the terrain become more transparent. Up to four moons represent agents. Their orbits widen as you approach, so look around the planet to spot them.
- **Failures.** A failed call leaves a small red fracture at its location. For an agent call, look directly below its light on the aurora. Replay reveals each fracture when the call fails. Volcanic worlds also have natural lava flows, even when every call succeeds.
- **Labels.** Fixed-size captions along the sides of the map connect to objects with fine lines. Active work has priority. Within each activity group, the most recently used projects and sessions and the newest prompts get first choice of space. Objects near the centre can use either side. Pause the pointer over an object to highlight its caption or reveal it. A quick pass skips the preview. Click a caption or its object to select it.
- **Replay.** Open a planet and choose Replay beside the prompt. The map, log and branch counts follow the same timeline. Long gaps are compressed to fit up to 15 seconds of activity at normal speed, plus time for the completion sequence. Replay uses recorded events only. New calls on the same prompt return the view to live activity.
- **City lights and auroras.** As the camera settles into orbit, the main thread lights up on the night side. Each cluster marks a call. The colour shows the kind of tool, small warm villages mark Claude’s notes, red signals failure and a pulsing light with a ring means a call is running. Agent calls branch into luminous ribbons above the surface. Nested agents branch again.
- The newest main-thread event is labelled `LATEST`. Hover over a light or a log row to see its caption, or click to open the call. Drag to bring the far side into view. The selected caption stays pinned while you preview another call. If the selected light turns out of sight, its line disappears until the light returns. Select another call to replace the pin or press Esc to clear it.
- **Completed responses.** A final reply turns the last site into a golden capital. A wave travels along the main route, districts light up and a RESPONSE COMPLETE caption shows a preview. Replay repeats the three-second sequence. Reopening the prompt shows the settled city. The golden city lights appear only in the surface view. Interrupted turns receive no completion marker.
- While Claude is thinking, golden streets branch across the globe at the next site. A side caption points to the growing city. When a main-thread tool starts, its colour travels through those streets. Each site keeps its own layout during replay and across restarts. In low orbit, bright terrain highlights soften. Streets darken the ground beneath them and thin nearby clouds as they grow. On bright terrain, highways have dark edges and a blue lane around a luminous centre. At night, the lights retain their glow.
- New galaxies, stars, planets and lights grow into view.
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
- The window is `companion/space.html` with modules beside it: `space/main.js` decides where everything is and what it means, and `space/scene.js` draws it with [three.js](https://threejs.org) (bloom, procedural planets, instanced aurora ribbons). The labels are a 2D canvas over the top and the panels are plain DOM.
- three.js is copied into `companion/vendor/three` and served by the map's own server, so the window still loads nothing from the internet.

A mod's pane can only draw the elements Claude Code provides, with no canvas, which is why the map is a separate window.

### What stays on your machine

Everything. The server listens on `127.0.0.1` only.

- Every write to the server needs a token. The server writes it to `~/.claude/observatory/server.json` (yours alone to read); the mod reads it from disk and the page has it inlined.
- The server rejects requests whose `Host` is not its own, so a web page cannot reach it by pointing its own name at your machine.
- The mod sends session titles, project paths, status and tool names. It never sends prompt text.
- Transcripts are read by the server directly, so prompt text, tool inputs and the first lines of tool output appear in the map window.
- The window can ask for two things: open a session, or start a new one in a project the mod reported. Session ids and project paths are checked before a link is opened.
- On Windows, where file modes mean nothing, `server.json` is kept from other accounts by being in your profile folder.

### macOS and Windows

The two systems differ in a handful of places, all spelled in `companion/platform.mjs` and used by both the mod and the server:

| | macOS | Windows |
| --- | --- | --- |
| The desktop app's records | `~/Library/Application Support/Claude` | `%LOCALAPPDATA%\Claude-Data\<package>`, or `%APPDATA%\Claude` for older installs |
| Opening a session or a page | `open` | `rundll32 url.dll,FileProtocolHandler` |
| The map's own window | Chrome | Chrome, else Edge |
| The folder picker | `osascript` | Windows PowerShell's folder dialog |
| Paths | `/Users/you/project` | `C:\Users\you\project`; either slash, any case |

A path is read by its own spelling, so nothing has to ask which system it is on. Adding a system means adding a branch to each function in that file, and a row to its tests in `tests/platform.test.mjs`.

### Limits

- The 60 most recent projects are drawn, and the 60 most recent sessions of each.
- A long transcript is read from its last 32 MB. Calls from before that are grouped under one prompt, "(earlier in this session)".
- An opened call shows up to 900 characters of its input and 12 lines of its output.
- The activity panel on layers 1 and 2 only hears sessions that have the mod loaded.
- The map needs WebGL 2 and uses a fair amount of GPU. It draws at half rate when nothing is happening, stops while the window is hidden, and lowers its resolution on a machine that cannot keep up.
- Planets creep along their orbits, so a label in a solar system does not stay in one spot for ever.

## Demo mode

Demo mode shows made-up projects, so you can try Observatory or take screenshots without your own work showing. The pane and the map use the same seed, `companion/demo-seed.mjs`, so they show the same projects.

### The pane

Type `/observatory demo`. Type it again to go back to your own projects.

- It lasts for the session you turned it on in. Other windows keep your real projects.
- Nothing is read from or written to your real data: no session scan, nothing pushed to your map, and clearing or opening rows is not saved.
- Opening a session, starting one, adding or creating a folder, and the map do nothing. A short message says so.
- Turning it on or off clears the search box and closes open projects.

### The map

```bash
node companion/server.mjs --demo --port 47616 --open
```

Use a port other than 47615 so it does not clash with your real map. A demo server writes no `server.json`, so the mod never finds or pushes to it, and opening or starting a session from it does nothing. In the window's console, `window.__map` exposes `go`, `jumpTo` and `state()` for moving between layers and inspecting what is drawn.

Server options: `--port <n>` (or `OBSERVATORY_PORT`), `--data <dir>` for where `server.json` goes, `--demo`, `--open`, and `--detach` to start it in the background and return (how the mod starts it).

### What the seed shows

28 projects under `~/Developer`, `~/work` and `~/sandbox`, all in a made-up home folder (spelled the macOS way on every system). More than 25, so the pane shows **Show all 28 projects**. Most have only quiet history, spread from minutes to months old, so the universe has busy galaxies in the middle and idle ones further out. `new-idea` is pinned with no sessions yet.

A few sessions are seeded to show particular features:

| Where | Session | Pane | Map (profile) |
| --- | --- | --- | --- |
| atlas-api | Fix the login loop on expired tokens | Running | `live`: keeps working while you watch, with agents and nested agents |
| atlas-api | Observatory demo tour | You are here | `tour`: every tool colour, agents, nested agents, failures and a completed reply. The best planet to replay |
| atlas-api | Rate-limit the public endpoints | Unread | `agents`: many agents, so several moons and auroras |
| atlas-api | Why do the auth tests fail on CI? | Read | `failing`: failed tests, type errors and edits, each a red fracture |
| harbor-web | Choose a charting library for the dashboard | Needs you | `waiting`: web and MCP calls, ending on an open question |
| harbor-web | Add a dark theme toggle to settings | Running | `thinking`: pauses before each first call, so golden streets grow |
| harbor-web | Speed up the product search page | Unread | `complete` |
| ledger | Research double-entry libraries | Unread | `web`: web searches, fetches and MCP calls |
| field-notes | Sync notes to the phone app | Unread | `long`: 14 prompts, so many orbits, and calls grouped under "(earlier in this session)" |
| field-notes | What does the export format look like? | Read | `quick`: prompts answered without any calls |

atlas-api has 24 sessions, so expanding it shows **Show more**. Every other session is filler: a few finished prompts with everyday calls.

To change what a demo shows, edit `companion/demo-seed.mjs`. Each featured session takes `title`, `status` (`running`, `waiting` or `done`), `ago` (minutes), `profile`, and optionally `current` or `read`. The profiles are `DEMO_PROFILES` in `companion/server.mjs`.

For README screenshots: turn on `/observatory demo`, run the demo map, then press Cmd+Shift+4 (Win+Shift+S on Windows) and drag around just the pane or the map window.

### The demo video

```bash
node video/record.mjs
```

Records a scripted tour of the demo map to `video/out/observatory-demo.mp4`. It needs Chrome (or Edge on Windows; `CHROME_PATH` names another) and `ffmpeg`. It has only been run on macOS. The tour is a list of scenes in `video/storyboard.mjs`; see [video/README.md](video/README.md) for how to change it.

## Development

```
.claude-plugin/plugin.json   manifest
hooks/register.tsx           the mod: events, commands, the pane
hooks/rich.tsx               the pane as the desktop app draws it, in the map's palette
hooks/logo.ts                the Observatory mark, generated from assets/observatory
hooks/demo.ts                the pane's side of demo mode
hooks/data.ts                parsing session records and transcripts (no engine calls)
hooks/host.ts                the system's own commands: opening links, the folder picker, finding node
hooks/companion.ts           starting the map server and pushing to it
types/index.d.ts             the contract for what the mod keeps in state
companion/server.mjs         the map's server
companion/platform.mjs       what differs between macOS and Windows: paths, data folders, commands
companion/space.html         the map window
companion/demo-seed.mjs      the made-up projects demo mode shows, in pane and map
companion/demo.mjs           expands the seed into projects and sessions, for both sides
companion/space/main.js      the map: layout, camera, labels, panels, live data
companion/space/scene.js     the scenery: sky, galaxies, sun, planets, surface lights and auroras
companion/turn.mjs            recognition of normal end-of-turn records
companion/space/completion.js final reply selection and completion timing
companion/space/replay.js    the playback clock for recorded events
companion/space/city.js      branching street layouts and light timings
companion/space/galaxy.js    seeded galaxy shapes, session placement and project framing
companion/space/world.js     seeded planet profiles, call positions and fractures
companion/space/util.js      shared math
companion/vendor/three/      three.js 0.187 (MIT), only the files the map imports
video/record.mjs             records the demo video; video/storyboard.mjs is its script
tests/pane.test.tsx          pane tests
tests/*.test.mjs             map tests (node --test)
assets/observatory/          the logo: full colour, mono, PNG sizes
assets/screenshots/          the README's pictures, frames from the demo video
```

The type-check needs `.claude-plugin/types/`, which is not in the repository. Claude Code writes it the first time it loads the mod from this folder (`claude --plugin-dir`), so do that once before running `tsc`.

```bash
npx -p typescript tsc -p . --noEmit
```

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

```bash
node --test "tests/*.mjs"
```

The quotes let Node expand the pattern itself, so the same line works in PowerShell, cmd and a POSIX shell (Node 21 or later).

Known issues:

- The pane tests need Claude Code 2.1.347 or later. Older test kits refuse a `Box` inside a `Button` on the desktop surface, which the pane uses throughout. The desktop app draws the pane with the Claude Code it carries, so an app that carries an older one skips the pane for the same reason: update the app.
- `claude plugin validate` warns that `timeoutMs` is not a fetch option, though the project's own type-check accepts it.

`.claude/launch.json` holds a preview configuration, `observatory-demo`, that runs the demo server on port 47616.

## Credits

The transcript status logic in `hooks/data.ts` is adapted from [sessions-panel-mod](https://github.com/wendyyyanto/sessions-panel-mod) (MIT, Copyright (c) 2026 wendyyyanto).

The map is drawn with [three.js](https://threejs.org) (MIT); its licence is in `companion/vendor/three/LICENSE`.

## License

MIT. See [LICENSE](LICENSE).
