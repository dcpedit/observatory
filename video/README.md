# Observatory feature reel

Run `node video/showcase.mjs --ui` to render the 44-second full-interface edit to
`video/out/observatory-features.mp4` (1080p60, stereo). Use `--ui --proof` to sample
three frames per cue. The demo server runs on port 47620. Requirements are listed below.

Edit [features.mjs](features.mjs) to change the sequence. Each entry specifies beats,
destination, camera rotation in radians, optional action and optional initial pitch and
distance. A destination starts a new shot. Use `[]` for the overview or `null` to keep
moving in the same shot. The renderer fades to black over the last 150 ms before a cut.
Incoming shots start at normal brightness.

At 0:20 the camera moves close to the active dark-theme prompt. The recording tab
buffers three main-thread demo calls, then starts them at 0:21.8, 0:23.6 and 0:25.4.
Each runs for 1.5 seconds with 0.3 seconds between calls. Both the full render
and proof stills wait for the demo server to supply the events.

At 0:31 the replay shot begins. The app plays at 4× for part of the timeline.
At 0:34 the slider travels back to 15% and forward once to 67%.

[interface.js](lib/interface.js) holds the UI at a fixed scale and marks selections
with a ripple. The recording tab hides the added pointer and caption strip and reserves
room for playback controls. [score.mjs](lib/score.mjs) follows the beat lengths and
action timing. The application itself is unchanged.

# Observatory showcase

Run `node video/showcase.mjs` to make `video/out/observatory-showcase.mp4` (38 seconds,
1080p60, stereo). It uses the same Chrome, Node and ffmpeg requirements as the walkthrough
below and starts a separate demo server on port 47619. Use `--proof` to sample three frames
per shot as JPEGs in `video/out/` without encoding a movie.

The shot list in [showcase.mjs](showcase.mjs) sets durations in beats, map destinations,
camera endpoints and titles. [cinema.js](lib/cinema.js) steps the real map in a temporary
browser tab, captures the WebGL canvas without the interface and composites titles.
Camera motion advances one frame at a time even when rendering takes longer than playback.
The demo server still runs in real time, so live activity can vary between takes.
[score.mjs](lib/score.mjs) synthesizes the music at 48 kHz with a melodic cue at each cut.
The chord progression and percussion changes are arranged for this specific edit.

# The demo video

A scripted tour of the Observatory map in demo mode, recorded from the real page. Nothing is
screen-captured by hand: `record.mjs` starts the demo server, opens the map in headless Chrome,
works it with a pointer the way a person would, and encodes what the page drew. Run it again
after changing the map or the script and you get a new video.

```bash
node video/record.mjs
```

The video is written to `video/out/observatory-demo.mp4` (1920 × 1080, 60 fps, no audio, about
three and a half minutes). `video/out/` is not checked in.

## Requirements

- Google Chrome (or Chromium or Edge; set `CHROME_PATH` to use another binary)
- `ffmpeg` on the path
- Node.js 22 or later, for its built-in WebSocket. There are no packages to install.
- About 6 GB of free disk while recording. Frames are stored first and encoded afterwards, so
  encoding never slows the map down. The stored frames are deleted when the video is done.

## Changing the video

Everything about what the video shows is in [`storyboard.mjs`](storyboard.mjs): the size and
frame rate at the top, then one entry per scene. A scene is a few lines of plain steps:

```js
await t.caption('Layer 2 · Galaxy', 'Inside a project, every <b>star</b> is a session.')
await t.point({ session: 'Fix the login loop' }, { hold: 1.8 })   // rest the pointer on a star
await t.dblclick({ session: 'Observatory demo tour' })            // go into it
await t.drag(-220, 45, { seconds: 3.4 })                          // turn the view
```

The comment at the top of the file lists every step and every kind of target. Things on the map
are named, not given as coordinates (`{ project: 'atlas-api' }`, `{ prompt: 'newest' }`,
`{ call: { status: 'error' } }`), so a scene keeps working when the layout changes.

To change captions or timing, edit the text and the `hold` and `seconds` values. To change the
order, move scenes in the list. To leave a scene out, add `skip: true` to it. To tour different
sessions, change the constants above the scenes (`TOUR`, `THINKING`, `WAITING`, and so on).

What the map contains comes from the demo seed, `companion/demo-seed.mjs`, and the profiles in
`companion/server.mjs`. See "Demo mode" in the main README.

## Working on one scene

```bash
node video/record.mjs --list
```

```bash
node video/record.mjs --only replay
```

```bash
node video/record.mjs --only planet,replay
```

`--only` records just those scenes, to `video/out/<names>.mp4`. Each scene has a `setup` that
takes the map to where the scene starts, so any scene can be recorded alone. When you add a
scene, give it one.

```bash
node video/record.mjs --stills
```

`--stills` records nothing and saves a picture at the end of each scene to `video/out/stills/`.
It is the quick way to check that every step still finds its target.

Other options: `--fps 30`, `--out path/to/file.mp4`, `--port 47617`, and `--headed` to watch it
happen in a Chrome window.

If a step fails (a target that never appears, a replay that never ends), the run stops, says
which step, and saves the page as it was to `video/out/failed.jpg`.

## How it works

```
record.mjs ──starts──▶ companion/server.mjs --demo        a fresh server, so every take matches
record.mjs ──DevTools protocol──▶ headless Chrome         mouse, wheel, screencast frames
lib/overlay.js   in the page: the pointer, caption band, title card, and finding things by name
lib/director.mjs the steps a scene can take (t.point, t.click, t.drag, …)
lib/recorder.mjs frames → constant-rate capture → H.264
lib/cdp.mjs      starts Chrome with a throwaway profile and talks to it
```

- The window is 1536 × 864 CSS pixels drawn at 1.25×, so the map's text is a comfortable size in
  a 1080p frame. Change `video.width`, `height` and `scale` together to keep 16:9.
- The caption band sits under the app, which is made 56 px shorter, so captions never cover the
  map. Set `video.band` to 0 for no captions.
- Chrome draws on the GPU even when headless. If it falls back to software drawing the script
  warns; `--headed` usually fixes it.
- The map is not changed for the recording. The overlay reads `window.__map`, the same handle
  the README describes for the console.

## Things to know

- The demo's running sessions work in real time, so two takes differ in which calls arrive when.
  The scene that watches a session think waits for its first call rather than a fixed time.
- Escape is sent to the page as a key event, not typed. A real Escape keypress makes headless
  Chrome stop drawing.
- A `<select>` menu (the replay speed) is drawn by the browser, not the page, so it does not
  appear in the capture. `t.choose` points at it and sets the value.
