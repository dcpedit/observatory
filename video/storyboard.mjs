// The demo video, scene by scene. Edit this file to change the video; record.mjs plays it.
//
// A scene is { id, about, setup, run }:
//   run(t)    what the video shows. Scenes play in order, each starting where the last one ended.
//   setup(t)  takes the map to where the scene starts, unrecorded. Only used when the scene before
//             it was not played (node video/record.mjs --only planet), so one scene can be redone alone.
//   skip      true leaves the scene out of the full video.
//
// What t can do (lib/director.mjs), times in seconds:
//   t.caption(tag, text)        the band under the map. Text takes HTML: <b>, and the classes run,
//                               wait, err, gold and agent for the map's own colours
//   t.point(target)             move the pointer there and rest, which previews it
//   t.click(target)             mark a galaxy, star or planet; open a light's call; press a button
//   t.dblclick(target)          go into it
//   t.drag(dx, dy, {seconds})   turn the view
//   t.scroll('in' | 'out')      one scroll gesture: opens or closes a layer
//   t.zoom('in' | 'out', {by})  move closer or further within a layer
//   t.key('Escape' | 'Enter')
//   t.wait(s), t.settle()       wait a while; wait for the camera to arrive
//   t.cut(fn)                   fade out, do fn unrecorded, fade in
//   t.goto({project, session, prompt})   move with no pointer, for setup and cuts
//   t.replay.scrub(f), .until(f), t.choose(selector, value), t.card({...}), t.js(code)
//
// A target is one of:
//   { project: 'atlas-api' }                 a galaxy, by project name
//   { session: 'demo tour' }                 a star, by part of its title (add in: 'project' if two match)
//   { prompt: 'newest' | 'oldest' | n }      a planet; n counts from the oldest, negative from the newest
//   { call: { name: 'Bash', status: 'error', kind: 'agent', cat: 'web', label: 'tests' } }
//                                            a light: the match nearest the middle of the planet
//   { el: '.chip', text: 'dark theme' }      anything in the page, by CSS selector and text
//   [x, y]                                   a point on the map, as fractions of its width and height
//
// The projects, sessions and what each planet holds come from companion/demo-seed.mjs.

export const video = {
  width: 1536, height: 864, // the window, in CSS pixels: this sets how big the map's text is
  scale: 1.25,              // device pixels per CSS pixel: 1536 × 1.25 = a 1920 × 1080 video
  band: 56,                 // the caption band's height; 0 for no captions
  fps: 60,
  jpeg: 95,                 // capture quality, 0-100
  crf: 20,                  // x264 quality: lower is sharper and bigger (18 is near lossless, 23 is small)
}

// Where the tour spends its time. Change these to tour other sessions.
const TOUR = { project: 'atlas-api', session: 'Observatory demo tour' }
const THINKING = { project: 'harbor-web', session: 'dark theme' }
const WAITING = { project: 'harbor-web', session: 'charting library' }
const FAILING = { project: 'atlas-api', session: 'auth tests' }
const AGENTS = { project: 'atlas-api', session: 'Rate-limit' }

export const scenes = [
  {
    id: 'title',
    about: 'Title card, fading to the universe',
    async setup(t) {
      await t.cardOn({ text: 'Every project, session, prompt and tool call\nas a live map you zoom through', fade: 0 })
      await t.wait(9) // unrecorded: lets the demo's sessions fill the activity log before the map is first seen
    },
    async run(t) {
      await t.wait(3)
      await t.cardOff(1.2)
    },
  },

  {
    id: 'universe',
    about: 'Layer 1: galaxies, the console, hover and mark',
    setup: t => t.goto({}),
    async run(t) {
      await t.caption('Layer 1 · Universe', 'Every project is a <b>galaxy</b>. Projects in use sit at the centre; idle ones drift further out.')
      await t.drag(-190, 40, { from: [.5, .25], seconds: 4.5 })
      await t.caption('Console', 'The tabs count what is <span class="run">running</span>, what <span class="wait">needs you</span>, and every project and session.')
      await t.point({ el: '#t0' }, { hold: .9 })
      await t.point({ el: '#t1' }, { hold: .9 })
      await t.point({ el: '#t3' }, { hold: .7 })
      await t.caption('Activity', 'Below the map, tool calls stream in from every session as they happen.')
      await t.point({ el: '#term .row', nth: -1 }, { hold: 2.2 })
      await t.caption('Hover', 'Rest the pointer on a galaxy to preview it. <span class="wait">Amber</span>: a session there is waiting on you.')
      await t.point({ project: 'harbor-web' }, { hold: 2.4 })
      await t.caption('Mark', 'Click to mark one: a gunsight locks on. <span class="run">Green</span>: a session there is at work.')
      await t.click({ project: TOUR.project }, { hold: 2 })
      await t.caption('Zoom', 'Scroll in, or double-click, to enter what you marked.')
      await t.wait(.9)
      await t.scroll('in', { strength: 10 })
    },
  },

  {
    id: 'galaxy',
    about: 'Layer 2: one project, a star per session',
    setup: t => t.goto({ project: TOUR.project }),
    async run(t) {
      await t.caption('Layer 2 · Galaxy', 'Inside a project, every <b>star</b> is a session, winding out from the core newest to oldest.')
      await t.settle({ hold: .6 })
      await t.drag(260, -60, { from: [.5, .18], seconds: 3.6 })
      await t.caption('Stars', 'A session at work burns <span class="run">green</span>. The rest cool from blue-white to orange as they age.')
      await t.point({ session: 'Fix the login loop' }, { hold: 1.8 })
      await t.point({ session: 'Why do the auth tests' }, { hold: 1.2 })
      await t.caption('Sessions', 'The list on the right has every session. New Session + starts one in this project.')
      await t.point({ el: '#list .row', nth: 2 }, { hold: 1 })
      await t.point({ el: '#act' }, { hold: 1.4 })
      await t.caption('Enter', 'Double-click a star to open its session.')
      await t.point({ session: TOUR.session }, { hold: 1.2 })
      await t.dblclick()
    },
  },

  {
    id: 'system',
    about: 'Layer 3: one session, a planet per prompt',
    setup: t => t.goto(TOUR),
    async run(t) {
      await t.caption('Layer 3 · Solar system', 'A session is a sun, and every prompt you sent is a <b>planet</b>. The newest orbits closest.')
      await t.settle({ hold: 1 })
      await t.drag(-220, 45, { from: [.5, .15], seconds: 3.4 })
      await t.caption('Planets', 'Each prompt seeds its own world. <span class="gold">Golden lights</span> mean a finished reply; <span class="err">fractures</span> mark failed calls.')
      await t.point({ prompt: -2 }, { hold: 1.6 })
      await t.point({ prompt: 'oldest' }, { hold: 1.4 })
      await t.caption('Log', 'The panels follow the layer: every call in this session, and its prompts with their calls and agents.')
      await t.point({ el: '#term .row', nth: -3 }, { hold: 1.3 })
      await t.point({ el: '#list .row', nth: 1 }, { hold: 1.3 })
      await t.caption('Enter', 'Double-click a planet to drop into low orbit.')
      await t.point({ prompt: 'newest' }, { hold: .9 })
      await t.dblclick()
    },
  },

  {
    id: 'planet',
    about: 'Layer 4: city lights, auroras, opening a call',
    setup: t => t.goto({ ...TOUR, prompt: 'newest' }),
    async run(t) {
      await t.caption('Layer 4 · Planet', 'Everything one prompt set off. Each cluster of <b>city lights</b> is a tool call, linked in order.')
      await t.settle({ hold: 2.2 })
      await t.caption('Auroras', '<span class="agent">Agents</span> branch into ribbons of light above the surface, nested agents branch again, and each is a moon.')
      await t.drag(-330, 30, { from: [.36, .3], seconds: 4.5 })
      await t.wait(.8)
      await t.drag(250, -20, { seconds: 3.5 })
      await t.caption('Calls', 'Colour is the kind of tool. Click a light to open its call: the full command and what it returned.')
      await t.click({ call: { name: 'WebFetch', depth: 0 } }, { hold: 2.6 })
      await t.caption('Failures', 'A failed call leaves a <span class="err">red fracture</span>, on the map and in the log.')
      await t.click({ call: { status: 'error' } }, { hold: 2.8 })
      await t.key('Escape', { hold: .6 })
    },
  },

  {
    id: 'replay',
    about: 'Replay a prompt: speed, scrubbing, the completion sequence',
    setup: t => t.goto({ ...TOUR, prompt: 'newest' }),
    async run(t) {
      await t.caption('Replay', 'Replay rebuilds the prompt in the order it happened. The map, the log and the counts keep time.')
      await t.click({ el: '#play' }, { hold: .3 })
      await t.point([.3, .78], { hold: 0 })
      await t.replay.until(.3)
      await t.caption('Replay', 'Change speed from 0.5× to 4×, pause, or drag the timeline.')
      await t.choose('#speed', 2)
      await t.replay.until(.62)
      await t.click({ el: '#play' }, { hold: .5 })
      await t.replay.scrub(.42, { hold: .7 })
      await t.click({ el: '#play' }, { hold: .2 })
      await t.point([.3, .78], { hold: 0 })
      await t.replay.until(.68)
      // the last three seconds of a replay are the completion sequence: back to 1× in time to watch it
      await t.caption('Complete', 'The final reply turns the last site into a <span class="gold">golden capital</span>, and a wave runs the whole route.')
      await t.choose('#speed', 1, { hold: 0 })
      await t.point([.3, .78], { hold: 0 })
      await t.replay.until(1)
      await t.wait(2.2)
      await t.click({ el: '#stop' }, { hold: .8 })
    },
  },

  {
    id: 'live',
    about: 'The Active strip: fly to sessions that are thinking, working and waiting',
    setup: t => t.goto({ ...TOUR, prompt: 'newest' }),
    async run(t) {
      await t.caption('Active', 'Every session that is running or waiting on you is one click away, from any layer.')
      await t.point({ el: '.chip', text: THINKING.session }, { hold: 1.3 })
      await t.click()
      await t.point([.3, .8], { hold: 0 })
      await t.caption('Thinking', 'While Claude thinks, <span class="gold">golden streets</span> grow across the globe where the next call will land.')
      await t.settle({ hold: .8 })
      await t.zoom('in', { by: .3, seconds: 3.5, over: [.42, .5] })
      // the demo's thinking session waits 14 s before its first call
      await t.until('window.__map.state().chain.some(c => c.status === "running" && c.name !== "Note")', { timeout: 40 })
      await t.caption('Live', 'When a tool starts, its colour runs through the streets. A <span class="run">pulsing ring</span> means the call is still running.')
      await t.wait(2.5)
      await t.zoom('out', { by: .3, seconds: 2.5 })
      await t.drag(-150, 40, { from: [.34, .3], seconds: 3 })
      await t.wait(3.5)
      await t.caption('Needs you', '<span class="wait">Amber</span> is a session that stopped to ask you something.')
      await t.click({ el: '.chip', text: WAITING.session }, { hold: .2 })
      await t.point([.3, .8], { hold: 0 })
      await t.settle({ hold: 2.6 })
      await t.caption('Needs you', 'Open in Claude, or Enter, takes you straight to it to answer.')
      await t.point({ el: '#act' }, { hold: 2 })
    },
  },

  {
    id: 'worlds',
    about: 'A montage: a long session, a planet of failures, a planet of agents',
    setup: t => t.goto({ ...WAITING, prompt: 'newest' }),
    async run(t) {
      await t.cut(async () => {
        await t.goto({ project: 'field-notes', session: 'Sync notes' })
        await t.caption('Long sessions', 'Fifteen prompts, fifteen orbits. Planets creep along them, the inner ones fastest.')
        await t.wait(1.2)
      })
      await t.drag(-280, 60, { from: [.5, .12], seconds: 4.5 })
      await t.wait(.6)
      await t.cut(async () => {
        await t.goto({ ...FAILING, prompt: 'newest' })
        await t.caption('Worlds', 'Barren, terrestrial, desert, frozen, gas giant, volcanic, oceanic, exotic: no two prompts look alike.')
        await t.wait(1.2)
      })
      await t.drag(-260, 30, { from: [.35, .3], seconds: 4 })
      await t.wait(.6)
      await t.cut(async () => {
        await t.goto({ ...AGENTS, prompt: 'newest' })
        await t.caption('Agents', 'A prompt that fanned out to many <span class="agent">agents</span>: a sky full of auroras, and a moon for each.')
        await t.wait(1.2)
      })
      await t.drag(130, 20, { from: [.35, .3], seconds: 2.4 })
      await t.drag(-250, -10, { seconds: 3.6 })
      await t.wait(.6)
    },
  },

  {
    id: 'ascent',
    about: 'Back out through the layers, and the end card',
    setup: t => t.goto({ ...AGENTS, prompt: 'newest' }),
    async run(t) {
      await t.caption('Back out', 'Scroll out, press Esc, or use the breadcrumb to climb back up a layer at a time.')
      await t.point([.66, .7], { hold: .3 })
      await t.scroll('out', { strength: 8 })
      await t.settle({ hold: 1.2 })
      await t.key('Escape')
      await t.settle({ hold: 1.4 })
      await t.click({ el: '#crumbs .c', text: 'all projects' }, { hold: .3 })
      await t.point([.5, .2], { hold: 0 })
      await t.settle({ hold: .6 })
      await t.caption('Observatory', 'Everything on the map is something real, and it all stays on your machine.')
      await t.drag(300, 40, { seconds: 5 })
      await t.pointer(false)
      await t.cardOn({ text: 'Try it with made-up projects', code: 'node companion/server.mjs --demo --port 47616 --open', fade: 1.2 })
      await t.wait(4.5)
    },
  },
]
