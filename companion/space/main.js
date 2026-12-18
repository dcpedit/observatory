// The Observatory map as a universe: what is where, what it means, the labels, the console, the live data.
// What it all looks like is scene.js.
import { entrySlope, flightFrame, flightProgress, nearestAngle, wheelGuard, wheelTail, zoomPace, zoomWeight } from './camera.js'
import { orbitUnit, planetRadius, orbitSweep, worldFor, fractureStrength, callSites, PLANET_R } from './world.js'
import { frameProjects, overviewPitch, overviewYaw, galaxyFor, galaxyPitch, sessionSites } from './galaxy.js'
import { CAPTION_AT, finalReply, finaleTime } from './completion.js'
import { labelOrder, labelSide, clearSlot, drawCaption, drawLeader } from './labels.js'
import { track, signal, brackets } from './reticles.js'
import { cityAt, settlement } from './city.js'
import { timeline } from './replay.js'
import * as scene from './scene.js'
import { hash, rng, lerp, sub, len, norm, hsl, swell, tilt, planetOf } from './util.js'
const { token: TOKEN, demo: DEMO } = window.MAP
const $ = id => document.getElementById(id)

const css = c => `${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)}`
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]

// ───────────────────────── what the colours say
const STATUS_CSS = { running: '#4df0c0', waiting: '#ffc457', done: '#8fa3d0', error: '#ff6b6b', stopped: '#56668f' }
const CAT_CSS = { read: '#5aa9ff', write: '#ff9d5c', shell: '#c58bff', agent: '#ff6fb5', web: '#ffe066', mcp: '#3dd6d0', other: '#a8b3cf', reply: '#f4f6ff' }
const STATUS = Object.fromEntries(Object.entries(STATUS_CSS).map(([k, v]) => [k, hex(v)]))
const GOLD = '#ffcb70', capitalColor = hex(GOLD), villageColor = hex('#ffe7c5')
const CAT = Object.fromEntries(Object.entries(CAT_CSS).map(([k, v]) => [k, hex(v)]))
const HUES = [212, 262, 176, 318, 32, 140, 236, 288, 192, 350] // one per project, stable
function catOf(name) {
  if (name === 'Reply' || name === 'Note') return 'reply' // what Claude said, not a tool it used
  if (name === 'Agent' || name === 'Task') return 'agent'
  if (/^(Read|Grep|Glob|LS|NotebookRead|ToolSearch)$/.test(name)) return 'read'
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return 'write'
  if (/^(Bash|BashOutput|KillShell)$/.test(name)) return 'shell'
  if (/^Web/.test(name)) return 'web'
  if (name.startsWith('mcp__')) return 'mcp'
  return 'other'
}
const toolName = n => (n.startsWith('mcp__') ? n.split('__').pop() : n)

// ───────────────────────── the stage
const glc = $('gl'), hud = $('hud'), stage = $('stage')
const ctx = hud.getContext('2d')
const FOV = 46 * Math.PI / 180
const t0 = performance.now()
scene.init(glc)
if (DEMO) console.log(`scene ready in ${Math.round(performance.now() - t0)}ms`)

// ───────────────────────── the four layers
// 0: the universe: every project, a galaxy each.   1: one galaxy: its sessions, a star each.
// 2: one solar system: a session's prompts, a planet each.
// 3: in orbit over one planet: the network of calls a prompt set off.
const MAX_PROJECTS = 60, MAX_SESSIONS = 60
let clusters = [], sessions = [], byId = new Map()
let level = 0, focusC = null, focusS = null, focusP = null
let tasks = new Map(), prompts = [], chain = [], selected = null, watchState = 'idle'
let hover = null, focus = null // what the pointer is over; what a click has marked
const rings = [] // { node, at, color }: something just happened here

// ───────────────────────── bodies: how anything arrives on the map
// Everything drawn is a body on a spring. It has a place it belongs (home) and is pulled toward
// it, so nothing is ever put straight into position. A new body starts small at the point it
// grows from, is drawn out to its home, and shoves the bodies near it on the way: the map makes
// room for it. `rel` is its place relative to what it hangs off (a project, a session, a call).
const SPRING = 34, DAMP = 9
function body(o, from) { return Object.assign(o, { rel: from ? from.slice() : [0, 0, 0], vel: [0, 0, 0], home: [0, 0, 0], grow: 0, wait: 0, pos: [0, 0, 0], px: 0, alpha: 0, scr: null }) }
function stepBody(b, dt, at, turn) {
  if (b.wait > 0) b.wait -= dt
  else {
    b.grow = Math.min(1, b.grow + dt * (b.rate || 2.4))
    for (let a = 0; a < 3; a++) { b.vel[a] += ((b.home[a] - b.rel[a]) * SPRING - b.vel[a] * DAMP) * dt; b.rel[a] += b.vel[a] * dt }
  }
  const r = turn ? turn(b.rel) : b.rel // a star lies in the plane of its galaxy; a light turns with its planet
  for (let a = 0; a < 3; a++) b.pos[a] = at[a] + r[a]
}
// the neighbours of a newcomer are pushed away from where it is arriving, and spring back
function shove(list, who, reach, push) {
  for (const b of list) {
    if (b === who || !b.rel) continue
    const d = sub(b.pos, who.pos), l = len(d)
    if (l > reach) continue
    const dir = l > 1e-6 ? [d[0] / l, d[1] / l, d[2] / l] : norm([Math.sin(b.phase || 1), .3, Math.cos(b.phase || 1)])
    const f = push * (1 - l / reach)
    for (let a = 0; a < 3; a++) b.vel[a] += dir[a] * f
  }
}

// ───────────────────────── layer 0 and 1: projects and their sessions
// Where a project sits says how lately it was used: one with a session at work is at the
// centre, and the longer a project has been idle the further out it lies. The direction
// is the project's own, by name, so it drifts in and out along one line and is found again.
let overviewDist = 520
const HOT_MS = 24 * 3600e3
function layout(projects) {
  const now = Date.now(), was = new Map(clusters.map(c => [c.project.path, c]))
  const cs = projects.slice().sort((a, b) => b.lastAt - a.lastAt).slice(0, MAX_PROJECTS).map(p => {
    const r = rng(hash(p.path)), shown = p.sessions.slice(0, MAX_SESSIONS)
    const radius = 15 + 5.5 * Math.sqrt(shown.length + 1)
    const theta = r() * 6.2831853, y = (r() * 2 - 1) * .5, s = Math.sqrt(1 - y * y), jitter = r()
    const active = shown.some(x => x.status !== 'done'), ageH = Math.max(0, now - p.lastAt) / 3600e3
    const dist = active ? 10 + jitter * 12 : 34 + jitter * 10 + 42 * Math.log2(1 + ageH / 3)
    const hue = HUES[hash(p.path + '#') % HUES.length]
    return { type: 'cluster', project: p, radius, gR: radius * 1.32, active, hot: active || now - p.lastAt < HOT_MS, home: [Math.cos(theta) * s * dist, y * dist * .75, Math.sin(theta) * s * dist], seed: hash(p.path), tiltX: (r() - .5) * .9, tiltZ: (r() - .5) * .9, tint: hsl(hue, .75, .6), pale: hsl(hue, .5, .74), sessions: shown, nodes: [] }
  })
  for (let it = 0; it < 60; it++)
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const d = sub(cs[j].home, cs[i].home), l = len(d) || .01, want = (cs[i].gR + cs[j].gR) * 1.18
      if (l < want) { const k = (want - l) / l * .5; for (let a = 0; a < 3; a++) { cs[i].home[a] -= d[a] * k; cs[j].home[a] += d[a] * k } }
    }
  overviewDist = frameProjects(cs, W && H ? W / H : 1)
  // one already on screen starts from where it is and drifts to its new place; a new one grows where it belongs
  cs.forEach((c, i) => { const old = was.get(c.project.path); c.center = (old?.center ?? c.home).slice(); c.tracker = old?.tracker; c.signalAt = old?.signalAt; c.boostAt = old?.boostAt; c.grow = old ? old.grow : 0; c.wait = old ? 0 : was.size ? 0 : i * .03 })
  return cs
}

let largestProject = 1
function build(projects) {
  const before = byId, first = !before.size
  clusters = layout(projects); sessions = []; byId = new Map()
  largestProject = Math.max(1, ...clusters.map(c => c.project.sessions.length))
  for (const [i, c] of clusters.entries()) {
    c.rank = i
    // Sessions wind out from the middle of their project, newest first: anything at work, then the
    // most recent, then older and older toward the outskirts, each smaller and fainter than the last.
    const order = c.sessions.slice().sort((a, b) => (b.status !== 'done') - (a.status !== 'done') || (a.status !== 'done' ? (a.appId < b.appId ? -1 : 1) : b.ranAt - a.ranAt)) // those at work keep a fixed order among themselves: two busy sessions do not trade places with every update
    // Live activity updates frequently leave the order unchanged.
    const n = order.length, prev = before.get(order[0]?.appId)?.cluster
    const same = prev?.project.path === c.project.path && prev.nodes.length === n && order.every((s, k) => prev.nodes[k].id === s.appId)
    const sites = same ? null : sessionSites(galaxyFor(c.seed), order.map(s => s.appId))
    const fresh = []
    order.forEach((s, k) => {
      const old = before.get(s.appId)
      const node = old && old.rel ? old : body({ type: 'session', id: s.appId, phase: (hash(s.appId) % 628) / 100 })
      node.session = s; node.cluster = c; node.rank = k; node.age = n > 1 ? k / (n - 1) : 0
      if (sites) node.home = sites[k].map(v => v * c.gR)
      if (!old) { if (first) node.wait = c.wait + k * .012; else fresh.push(node) }
      c.nodes.push(node); sessions.push(node); byId.set(node.id, node)
    })
    c.fresh = fresh
    c.running = c.nodes.filter(n => n.session.status === 'running').length
    c.waiting = c.nodes.filter(n => n.session.status === 'waiting').length
  }
  // a session that has just appeared pushes its neighbours aside as it grows in
  for (const c of clusters) for (const node of c.fresh) { for (let a = 0; a < 3; a++) node.pos[a] = c.center[a]; shove(c.nodes, node, 9, 9) }
}
function drift(dt) {
  const k = 1 - Math.exp(-dt * .9)
  for (const c of clusters) {
    if (c.wait > 0) c.wait -= dt
    else if (c.grow < 1) c.grow = Math.min(1, c.grow + dt * 1.3)
    if (len(sub(c.home, c.center)) < .05) continue
    for (let a = 0; a < 3; a++) c.center[a] = lerp(c.center[a], c.home[a], k)
  }
}

// ───────────────────────── layer 2: the prompts of a session, planets round its star
// Each prompt is a planet on an orbit of its own. The newest is closest to the star and every prompt
// before it is one orbit further out, so the order they were asked in reads from the star outward.
// A new prompt forms at the star and is drawn out to the first orbit, and every planet before it
// moves out one. Where a planet is on its orbit is its own; it creeps along it, the inner ones faster.
const P_STEP = .17, P_FIRST = .68 // the first orbit stands clear of the star's corona
const orbitOf = k => P_FIRST + k * P_STEP
function layoutPrompts() {
  const n = prompts.length
  prompts.forEach((p, i) => {
    p.world ??= worldFor(focusS.id, p.id)
    p.k = n - 1 - i
    p.ang ??= (hash(p.id) % 6283) / 1000
    placePrompt(p, 0)
  })
}
function placePrompt(p, dt) {
  const r = orbitOf(p.k)
  p.ang += dt * .011 * Math.pow(P_FIRST / r, 1.5)
  p.home = [Math.cos(p.ang) * r, 0, Math.sin(p.ang) * r]
}
function recount(changed) {
  for (const p of prompts) { p.calls = 0; p.agents = 0; p.failed = 0; p.running = 0; p.events = [] }
  const by = new Map(prompts.map(p => [p.id, p]))
  for (const t of tasks.values()) {
    const p = by.get(t.prompt); if (!p) continue
    p.events.push(t)
    if (t.kind === 'agent') p.agents++; else if (t.name !== 'Reply' && t.name !== 'Note') p.calls++
    if (t.status === 'error') p.failed++
    if (recordedStatus(t) === 'running') p.running++
  }
  for (const p of prompts) {
    p.reply = p.interrupted ? null : finalReply(p.events)
    // A full snapshot can replace events. An incremental update only
    // invalidates the prompt it belongs to, not the whole solar system.
    if (changed === 'all' || changed === p.id) p.layout = null
    if (p.failed && !p.layout) p.layout = callSites(p.events)
    p.scars = p.layout?.scars ?? []
  }
}
const promptLive = p => !p.interrupted && (p.running > 0 || (!p.reply && p.k === 0 && focusS?.session.status === 'running'))

// ───────────────────────── layer 3: what one prompt set off, built on its planet and in orbit round it
// Surface lights follow the main thread. An agent's children follow a raised arc in
// the same coordinate frame, so both the lights and their paths turn with the world.
const ORBIT_DIST = 1.55
const rotY = (a, v) => { const c = Math.cos(a), sn = Math.sin(a); return [v[0] * c - v[2] * sn, v[1], v[0] * sn + v[2] * c] }
function buildChain(entering) {
  if (!focusP) { chain = []; return }
  focusP.layout ??= callSites(focusP.events)
  if (entering) thought.live = null
  const { sites, last, ordered } = focusP.layout
  chain = ordered
  const fresh = []
  for (const site of sites.values()) {
    const { call: t, home, fly, index, depth, k, prev, longitude } = site
    t.type = 'task'; t.cat ??= catOf(t.name); t.phase ??= (hash(t.id) % 628) / 100
    t.up = site.parent?.call
    if (!t.rel) {
      body(t, home)
      if (entering) t.wait = Math.min(.9, (depth ? index : k) * .012)
      else fresh.push(t)
    }
    Object.assign(t, { home, fly, index, depth, k, prev, longitude })
    if (depth) { t.city = null; continue }
    const kind = t === focusP.reply ? 'capital' : t.cat === 'reply' ? 'village' : 'city'
    if (t.city?.index !== index || t.city.kind !== kind) {
      const preview = thought.live?.city.index === index ? thought.live : null
      t.city = settlement(focusP.world.key, index, home, fly, kind, preview?.city)
      t.formation = preview && { at: performance.now(), age: preview.age, gain: preview.grow }
      if (preview) thought.live = null
    }
  }
  focusP.next = focusP.layout.next
  focusP.nextIndex = focusP.layout.nextIndex
  focusP.yawTo = (focusP.face ?? 0) + .3 - last
  // Only reframe if the user hasn't zoomed manually since entering this prompt.
  const frameDist = chain.some(t => t.depth > 1) ? 2.02 : chain.some(t => t.up) ? 1.86 : ORBIT_DIST
  if (entering || cam.tDist === focusP.frameDist) cam.tDist = frameDist
  focusP.frameDist = frameDist
  for (const t of fresh) { const r = rotY(focusP.yaw ?? focusP.yawTo, t.rel); for (let a = 0; a < 3; a++) t.pos[a] = focusP.pos[a] + r[a] }
}
const recordedStatus = t => (t.status === 'running' && focusS && focusS.session.status === 'done' && Date.now() - t.startedAt > 120000 ? 'stopped' : t.status)
const agentOf = t => { const p = tasks.get(t.parent); return p && p.kind === 'agent' ? p : null }

// Replay is local to this view. Never execute a call or change its recorded status.
let replay = null
const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }
const taskStatus = t => replay && replay.time < t.finish ? 'running' : recordedStatus(t)
function playbackControls() {
  $('playback').hidden = level !== 3 || !chain.length
  $('play').textContent = !replay || replay.time >= replay.duration ? '▶ REPLAY' : replay.playing ? 'Ⅱ PAUSE' : '▶ RESUME'
  for (const id of ['seek', 'elapsed', 'speed', 'stop']) $(id).hidden = !replay
}
function stopReplay() {
  if (!replay) return
  replay = null
  mark(null)
  playbackControls()
  panels()
}
function seekReplay(time) {
  const r = replay
  r.time = Math.max(0, Math.min(time, r.duration))
  if (r.time === r.duration) r.playing = false
  let count = 0, finished = 0, main = null
  for (const t of chain) {
    if (t.cue > r.time) break
    if (!t.up) main = t
    if (t.finish <= r.time) finished++
    count++
  }
  if (count !== r.count || finished !== r.finished) {
    r.count = count; r.finished = finished
    r.yaw = focusP.face + .3 - (main?.longitude ?? 0)
    if (focus?.cue > r.time) mark(null)
    if (logHover?.cue > r.time) logHover = null
    panels()
  }
  $('seek').value = r.time
  $('elapsed').textContent = `${r.time.toFixed(1)} / ${r.duration.toFixed(1)}s`
  wake()
}
function stepReplay(now) {
  if (!replay?.playing) return
  const r = replay
  const delta = Math.max(0, now - r.last) / 1000
  r.last = now
  if (deep < .95) return
  seekReplay(r.time + delta * Number($('speed').value))
  if (!r.playing) playbackControls()
}
$('play').onclick = () => {
  if (!chain.length || level !== 3) return
  if (!replay || replay.time === replay.duration) {
    const { events, duration } = timeline(chain, focusP.reply)
    chain.forEach((t, i) => Object.assign(t, events[i]))
    $('seek').max = duration
    replay = { duration, playing: true }
    mark(null); hover = logHover = null
    seekReplay(0)
    // Start near the first event without spinning back through every lap.
    focusP.yaw = replay.yaw
  } else replay.playing = !replay.playing
  replay.last = performance.now()
  playbackControls()
}
$('seek').oninput = () => {
  if (!replay) return
  replay.playing = false
  seekReplay(Number($('seek').value))
  playbackControls()
}
$('stop').onclick = stopReplay

// ───────────────────────── moving between layers
const cam = { unit: 1, target: [0, 0, 0], yaw: overviewYaw, pitch: overviewPitch, dist: 520, off: [0, 0, 0], tYaw: overviewYaw, tPitch: overviewPitch, tDist: 520 }
const projectDist = c => c.gR * 2.12 // close enough that the whole set of sessions fills the view
const SESSION_DIST = 3.9 // the star and its nearest half dozen orbits
// what the camera is held to: it follows this as it moves, plus where zooming has leaned it
const anchor = () => (level === 0 ? [0, 0, 0] : level === 1 ? focusC.center : level === 2 ? focusS.pos : focusP.pos)

function api(path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-map-token': TOKEN }, body: JSON.stringify(body) }).catch(() => undefined) }
function watch(id) {
  tasks = new Map(); prompts = []; chain = []; focusP = null; selected = null; busy = false
  watchState = id ? 'loading' : 'idle'
  api('/watch', { appId: id }).then(r => { if (id && focusS && focusS.id === id && (!r || !r.ok)) { watchState = 'missing'; chrome() } })
}
function go(lv, ref, shortcut = false) {
  momentum = null
  stopReplay()
  const was = focusS && focusS.id
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const entering = lv === 3 && level !== 3
  const leaving = lv === 2 && level === 3 && focusS === ref
  const globe = entering ? ref : leaving ? focusP : null
  // Start at the displayed pose, even when reversing an unfinished flight.
  cam.tYaw = cam.yaw
  if (lv === 1) cam.tPitch = galaxyPitch(ref, cam.tYaw)
  else if (lv !== level) cam.tPitch = [overviewPitch, 0, .72, .34][lv]
  if (entering) {
    ref.approach = { yaw: cam.yaw, pitch: cam.pitch, globe: ref.yaw ?? 0 }
    if (!reduced) cam.tYaw -= .28 * orbitSweep(ref, cam.yaw)
  } else if (leaving && globe?.approach) {
    cam.tYaw = globe.approach.yaw
    cam.tPitch = globe.approach.pitch
  }
  cam.flight = {
    waitFor: shortcut ? ref.id : null, start: performance.now(), depth: deep, target: cam.target.slice(),
    yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, unit: cam.unit,
    duration: reduced ? 350 : entering ? 1450 : leaving ? 950 : 1150,
  }
  // Keep the departing network alive while the destination takes over input.
  if (lv === 2 && focusP && ref === focusS) {
    cam.departing = { planet: focusP, calls: chain }
  } else cam.departing = null
  pendingHover = logHover = null
  captions.clear(); labelRects = []
  level = lv; hover = null; focus = null; selected = null; cam.off = [0, 0, 0]
  if (lv === 0) { focusC = focusS = focusP = null; cam.tDist = overviewDist }
  else if (lv === 1) { focusC = ref; focusS = focusP = null; cam.tDist = projectDist(ref) }
  else if (lv === 2) { focusS = ref; focusC = ref.cluster; focusP = null; chain = []; cam.tDist = SESSION_DIST }
  else {
    // the globe is turned so that the newest light faces you, the route trailing back across its face
    focusP = ref; ref.face = Math.PI / 2 - cam.tYaw
    for (const t of tasks.values()) if (t.prompt === ref.id) t.rel = null
    buildChain(true)
    // Start at the orientation visible in the solar system, on the nearest lap.
    ref.yaw = nearestAngle(ref.yaw ?? 0, ref.yawTo)
  }
  if (globe && !reduced) {
    cam.flight.globe = globe.yaw ?? 0
    cam.flight.turn = entering ? globe.yawTo : nearestAngle(globe.approach?.globe ?? cam.flight.globe, cam.flight.globe)
    if (leaving) globe.yawTo = cam.flight.turn
  }
  cam.flight.end = { unit: lv === 3 ? orbitUnit(ref) : 1, dist: cam.tDist, yaw: cam.tYaw, pitch: cam.tPitch }
  const now = focusS && focusS.id
  if (now !== was) watch(now || null)
  chrome()
}
// Straight to where a session is working, from anywhere on the map: into the session, and on into
// its newest prompt as soon as its prompts are known. The view flies there in one move.
function jumpTo(n) {
  if (focusS === n && prompts.length) return go(3, prompts.at(-1))
  go(2, n, focusS !== n || watchState === 'loading')
}
function interruptFlight() {
  if (!cam.flight) return
  cam.flight = null
  cam.tYaw = cam.yaw
  cam.tPitch = cam.pitch
}
const up = () => (level === 3 ? go(2, focusS) : level === 2 ? go(1, focusC) : level === 1 ? go(0) : undefined)

// ───────────────────────── input
let drag = null, moved = 0, mouse = null
stage.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = 0; stage.setPointerCapture(e.pointerId); stage.classList.add('drag') })
stage.addEventListener('pointermove', e => {
  mouse = [e.offsetX, e.offsetY]
  if (!drag) return
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy); drag = { x: e.clientX, y: e.clientY }
  if (!dx && !dy) return
  if (focusP) focusP.approach = null
  interruptFlight()
  cam.tYaw -= dx * .006; cam.tPitch = Math.max(-1.4, Math.min(1.4, cam.tPitch + dy * .005))
})
stage.addEventListener('pointerleave', () => { mouse = null })
// A click marks a thing and a double-click goes into it. A call has nothing beneath it: marking it
// opens its output in the log, and that is all there is to do with it.
function mark(hit) {
  const call = hit && hit.type === 'task' ? hit.id : null
  focus = hit
  if (call !== selected) { selected = call; panels() }
}
function enter(hit) {
  if (hit.type === 'cluster') go(1, hit)
  else if (hit.type === 'session') go(2, hit)
  else if (hit.type === 'prompt') go(3, hit)
  else mark(hit)
}
stage.addEventListener('pointerup', () => { stage.classList.remove('drag'); drag = null })
stage.addEventListener('click', e => {
  if (moved > 5 || e.detail > 1) return // a drag is not a click, and the second click of a double-click belongs to that
  const hit = pick(e.offsetX, e.offsetY)
  if (hit || level !== 3) mark(hit)
})
stage.addEventListener('dblclick', e => { const hit = pick(e.offsetX, e.offsetY); if (hit) enter(hit) })
// Zooming is how you change layer: far enough in and the next one opens, far enough out and it closes.
// The camera leans toward the current zoom destination before it opens.
// Filter the momentum of a layer change without blocking sustained scrolling.
// What a click has marked is what zooming in heads for; with nothing marked, it is what the pointer is nearest.
let momentum = null
const MAC = /Mac|iPhone|iPad/.test(navigator.platform)
stage.addEventListener('wheel', e => {
  e.preventDefault()
  // On a Mac the page follows your fingers, so pushing them away from you (a positive delta) is what
  // goes in. A pinch arrives as a wheel with ctrl held, and already has the right sign.
  const dy = MAC && !e.ctrlKey ? -e.deltaY : e.deltaY
  if (!dy) return
  if (wheelTail(momentum, dy, performance.now(), !!cam.flight)) return
  const was = level, inward = dy < 0
  momentum = null
  interruptFlight()
  const previousGoal = cam.tDist
  // the last layer has nothing beneath it: zooming in stops while its calls still fill the view
  // Nor does any layer let the view run far past the point where the next one opens or this one closes:
  // with nothing there to open, the way back would be a long scroll that looks like nothing happening.
  const floor = level === 3 ? PLANET_R * 1.9 : level === 2 ? 1.7 : level === 1 ? projectDist(focusC) * .35 : 30
  const roof = level === 0 ? overviewDist * 1.6 : level === 1 ? focusC.radius * 4.6 + 90 : level === 2 ? 20 : ORBIT_DIST * 2
  cam.tDist = Math.max(floor, Math.min(roof, cam.tDist * Math.exp(dy * .0015)))
  // where the pointer is plays no part: the view goes in on what is marked, or else on the middle of the
  // screen, and what opens is whatever lies nearest the middle
  const at = [W / 2, H / 2], base = anchor()
  const weight = zoomWeight(previousGoal, cam.tDist)
  const lean = to => { for (let i = 0; i < 3; i++) cam.off[i] = lerp(cam.off[i], to[i] - base[i], weight) }
  if (!inward) lean(base)
  if (level === 0) {
    const c = aim('cluster') || nearest(clusters.filter(c => c.scr), at)
    if (inward && c) { lean(c.center); if (cam.tDist < c.radius * 4 + 40) go(1, c) }
  } else if (level === 1) {
    const n = aim('session') || nearest(focusC.nodes.filter(n => n.scr), at)
    if (inward && n) { lean(n.pos); if (cam.tDist < projectDist(focusC) * .45) go(2, n) }
    else if (!inward && cam.tDist > focusC.radius * 4.6 + 60) go(0)
  } else if (level === 2) {
    const p = aim('prompt') || nearest(prompts.filter(p => p.scr), at)
    // A system zoom stays star-centred until a planet is explicitly
    // selected or the gesture crosses the surface entry threshold.
    if (inward && p) {
      if (focus === p) lean(p.pos)
      if (cam.tDist < 2.2) go(3, p)
    }
    else if (!inward && cam.tDist > 16) go(1, focusC)
  } else if (!inward && cam.tDist > ORBIT_DIST * 1.7) go(2, focusS)
  if (level !== was) {
    momentum = wheelGuard(cam.flight, dy)
    cam.flight.slope = entrySlope(cam.dist, previousGoal, cam.flight)
  }
}, { passive: false })
addEventListener('keydown', e => {
  if (e.key === 'Escape' && replay && !selected) { stopReplay(); return }
  if (e.target.closest('#playback') && e.key !== 'Escape') return
  if (e.key === 'Escape') { if (focus || selected) mark(null); else up() }
  else if (e.key === 'Enter') { const n = focus && focus.type === 'session' ? focus : focusS; if (n) openSession(n) }
})
const aim = type => (focus && focus.type === type ? focus : null)
const nearest = (list, at) => { let best = null, bd = 1e9; for (const o of list) { const d = Math.hypot(o.scr[0] - at[0], o.scr[1] - at[1]); if (d < bd) { bd = d; best = o } } return best }

// Clicking always uses the current hit. Hover waits for intent, including over log rows.
let logHover = null, pendingHover = null, hoverSince = 0, hoverAt = null
function updateHover(now) {
  const hit = drag || cam.flight ? null : logHover || (mouse && pick(...mouse))
  stage.classList.toggle('hot', !!hit && !logHover)
  const travelling = mouse && hoverAt && Math.hypot(mouse[0] - hoverAt[0], mouse[1] - hoverAt[1]) > 7
  if (keyOf(hit) !== keyOf(pendingHover) || (hit && hit !== hover && travelling)) {
    hoverSince = now
    hoverAt = mouse
  }
  pendingHover = hit
  if (now - hoverSince >= (hit ? 165 : 115)) hover = hit
}
let labelRects = [] // { x, y, w, h, hit } from the last frame
function pick(x, y) {
  for (let i = labelRects.length - 1; i >= 0; i--) { const r = labelRects[i]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.hit } // the label on top wins
  const near = (list, reach) => { let best = null, bd = 1e9; for (const n of list) { if (!n.scr) continue; const d = Math.hypot(n.scr[0] - x, n.scr[1] - y); if (d < Math.max(reach, (n.px || 0) + 4) && d < bd) { bd = d; best = n } } return best }
  if (level === 3) return deep > .6 ? near(chain, 12) : null
  if (level === 2) return deep < .4 ? near(prompts, 12) : null
  if (level >= 1) { const n = near(focusC.nodes.filter(n => n !== focusS), 13); if (n) return n }
  // a project is hit anywhere inside its cluster, but only from the view of them all: once you are
  // inside one, the galaxies beyond it are scenery
  if (level > 0) return null
  let best = null, bd = 1e9
  for (const c of clusters) { if (!c.scr) continue; const d = Math.hypot(c.scr[0] - x, c.scr[1] - y); if (d < c.scrR && d < bd) { bd = d; best = c } }
  return best
}
function openSession(n) { api('/open', { appId: n.id }); rings.push({ node: n, at: performance.now(), color: STATUS.running }) }

// ───────────────────────── frame
let W = 0, H = 0, dpr = 1, quality = 0, slowFrames = 0
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1); W = stage.clientWidth; H = stage.clientHeight
  if (!quality || quality > dpr) quality = dpr
  hud.width = Math.round(W * dpr); hud.height = Math.round(H * dpr)
  if (W && H) scene.resize(W, H, quality)
}
new ResizeObserver(resize).observe(stage)

let VP = null, last = performance.now(), awake = performance.now(), skip = false, deep = 0, sunAmt = 0, sunOf = null
// something happened (a hand on the map, news from a session): draw at full rate for a while
const wake = () => { awake = performance.now() }
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(ev, wake, { passive: true })
function project(p) {
  const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15]
  if (w <= .005) return null
  return [(x / w * .5 + .5) * W, (1 - (y / w * .5 + .5)) * H, w]
}
// A star's colour. One at work burns in the colour of its state; the rest run from white-hot (the
// newest session in its galaxy) down to an orange ember (the oldest).
const HOT = [1, .97, .9], BLUE_WHITE = [.81, .92, 1], EMBER = [1, .56, .3]
const starColor = (n, hot = HOT) => (n.session.status !== 'done' ? lerp3([1, 1, 1], STATUS[n.session.status], .62) : lerp3(hot, EMBER, Math.pow(n.age, .7)))

function frame(now) {
  requestAnimationFrame(frame)
  // with nothing going on, every other frame is enough
  if (!replay?.playing && now - awake > 2500 && (skip = !skip)) return
  const raw = (now - last) / 1000, dt = Math.max(0, Math.min(.05, raw)); last = now; frameDt = dt // never backwards, whatever the clock does
  if (!W || !H) return
  // a machine that cannot keep up draws fewer pixels instead of fewer frames
  slowFrames = raw > .034 && raw < .5 ? slowFrames + 1 : Math.max(0, slowFrames - 2)
  if (slowFrames > 90 && quality > 1) { quality = Math.max(1, quality - .5); slowFrames = 0; resize() }
  if (!drag && !cam.flight && level === 0) cam.tYaw += dt * .009 * Math.cos(now * .00009) // only the overview drifts: inside a project the labels hold still
  const time = now / 1000, ease = 1 - Math.exp(-dt * 7)
  stepReplay(now)
  const flight = cam.flight
  const progress = flight ? flightProgress(flight, now, watchState === 'missing') : 1
  const pose = flight && flightFrame(flight, flight.end, progress)
  deep = lerp(flight ? flight.depth : deep, level === 3 ? 1 : 0, pose ? pose.glide : 1 - Math.exp(-dt * 3.5))
  if (flight && progress >= 1) cam.flight = null
  if (focusS !== sunOf) { sunOf = focusS; sunAmt = 0 }
  sunAmt = lerp(sunAmt, level >= 2 ? 1 : 0, 1 - Math.exp(-dt * 3))

  // everything finds its place: galaxies drift, then each layer's bodies are stepped on their springs
  drift(dt)
  for (const c of clusters) { c.lay ||= v => tilt(c, v); for (const n of c.nodes) stepBody(n, dt, c.center, c.lay) }
  if (level >= 2) for (const p of prompts) {
    placePrompt(p, dt); stepBody(p, dt, focusS.pos)
    const radius = planetOf(p).radius
    p.rad = lerp(p.rad ?? radius, radius, ease)
  }
  if (deep < .001) cam.departing = null
  const planet = focusP || cam.departing?.planet
  const calls = cam.departing?.calls || chain
  // Use the mesh's exact radius, including its birth animation, for every layer.
  const scale = planet ? planetRadius(planet) / PLANET_R : 1
  if (planet) {
    // the globe turns to keep the newest light facing you; everything on and round it turns with it
    const yaw = replay ? replay.yaw : planet.yawTo
    planet.yaw = !replay && flight?.globe != null
      ? lerp(flight.globe, flight.turn, pose.glide)
      : lerp(planet.yaw, yaw, 1 - Math.exp(-dt * (replay ? 7 : 2)))
    const spin = v => rotY(planet.yaw, v).map(x => x * scale)
    for (const t of calls) stepBody(t, dt, planet.pos, spin)
  }

  // the camera stays with what is in focus, wherever that has moved to; distance eases by ratio, so
  // a dive from the whole map down to one prompt takes the same time as a small step
  const k = 1 - Math.exp(-dt * 2.6), base = anchor()
  const held = level === 0 ? null : level === 1 ? focusC.project.path : level === 2 ? focusS : focusP
  if (pose) {
    cam.yaw = pose.yaw
    cam.pitch = pose.pitch
    cam.dist = pose.dist
    cam.unit = pose.unit
    for (let i = 0; i < 3; i++) cam.target[i] = lerp(flight.target[i], base[i], pose.pan)
  } else {
    const turn = 1 - Math.exp(-dt * 5)
    cam.yaw = lerp(cam.yaw, cam.tYaw, turn)
    cam.pitch = lerp(cam.pitch, cam.tPitch, turn)
    // Keep the same framing as a live prompt accumulates more work.
    const unit = focusP ? orbitUnit(focusP) : 1
    cam.unit = lerp(cam.unit, unit, ease)
    const wasDist = cam.dist
    cam.dist = Math.exp(lerp(Math.log(cam.dist), Math.log(cam.tDist), k))
    const pace = zoomPace(wasDist, cam.dist, cam.tDist, 1 - k)
    // After arrival, follow the anchor exactly while it drifts or orbits.
    for (let i = 0; i < 3; i++) {
      if (held && held === cam.held) cam.target[i] += base[i] - cam.heldAt[i]
      const goal = base[i] + cam.off[i]
      cam.target[i] = goal + (cam.target[i] - goal) * pace
    }
  }
  cam.held = held; cam.heldAt = base.slice()
  const distance = cam.dist * cam.unit
  const eye = [cam.target[0] + distance * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.target[1] + distance * Math.sin(cam.pitch), cam.target[2] + distance * Math.cos(cam.pitch) * Math.cos(cam.yaw)]
  VP = scene.look(eye, cam.target, Math.max(.0005, distance * .02), 6000)
  const pxScale = H * scene.ratio / (2 * Math.tan(FOV / 2)), cssPx = pxScale / scene.ratio // device and css pixels per world unit, one unit away
  const world = px => px * 2.5 * distance / cssPx // a sprite this many css px across at the focus depth

  for (const c of clusters) { c.scr = project(c.center); c.scrR = c.scr ? Math.max(18, c.gR * .8 * cssPx / c.scr[2]) : 0 }

  const nodeData = scene.spriteBuf(sessions.length + prompts.length + calls.length * 2 + 8)
  let o = 0
  const put = (p, c, a, size, phase, kind = 1) => { nodeData[o++] = p[0]; nodeData[o++] = p[1]; nodeData[o++] = p[2]; nodeData[o++] = c[0]; nodeData[o++] = c[1]; nodeData[o++] = c[2]; nodeData[o++] = a; nodeData[o++] = size; nodeData[o++] = phase; nodeData[o++] = kind }
  // stars: the newer the session, the bigger and brighter; the one you are inside has become the sun
  for (const n of sessions) {
    const s = n.session, live = s.status !== 'done', mine = n.cluster === focusC, fade = Math.pow(n.age, .6)
    let px, a
    if (level === 0) { px = 0; a = 0 } // from out here a galaxy is only itself; its stars come out when you go into it
    else if (!mine) { px = 0; a = 0 } // only the galaxy you are in shows its stars
    else if (level === 1) { px = live ? 12 : lerp(9, 5.5, fade); a = live ? 1 : lerp(1, .65, fade) }
    else { px = n === focusS ? 0 : 3.6; a = n === focusS ? 0 : level === 2 ? .4 : .2 }
    n.px = lerp(n.px, px, ease); n.alpha = lerp(n.alpha, a, ease)
    // only a session that is working breathes; one waiting on you or idle holds still
    const beat = s.status === 'running' ? (.5 + .5 * Math.sin(time * 4 + n.phase)) * .25 : 0
    // a star that is not showing (hidden on this layer, or not yet grown) is not drawn at all
    const size = world(n.px * swell(n.grow) * (1 + beat)), shown = n.alpha * Math.min(1, n.grow * 2)
    if (size > 1e-6 && shown > .004) put(n.pos, starColor(n, BLUE_WHITE), shown, size, n.phase || 0)
    n.scr = n.grow > .02 ? project(n.pos) : null
  }
  // planets: scene.js draws the worlds; here, how big each is, how plainly it shows, where it is on screen
  // Keep the system in view through the approach. Only foreground
  // neighbors need to disappear to avoid covering the surface.
  const close = smooth((deep - .46) / .54)
  const planetDepth = planet ? project(planet.pos)?.[2] ?? distance : distance
  if (level >= 2) for (const p of prompts) {
    const live = promptLive(p)
    const brightness = .5 + .5 * Math.exp(-p.k / 10)
    p.alpha = lerp(p.alpha, p === planet ? lerp(brightness, 1, deep) : brightness, ease)
    p.scr = p.grow > .02 ? project(p.pos) : null
    const behindPlanet = p.scr ? smooth((p.scr[2] - planetDepth) / (.35 + p.rad)) : 0
    p.opacity = p === planet ? 1 : 1 - close * (1 - .42 * behindPlanet)
    for (const scar of p.scars) {
      const t = scar.call
      const clock = p === focusP ? replay?.time : undefined
      const target = fractureStrength(t, clock)
      if (clock != null) t.fracture = target
      else t.fracture = lerp(t.fracture ?? (p === focusP ? 0 : 1), target, ease)
    }
    p.px = p.scr ? Math.max(3.5, planetRadius(p) * cssPx / p.scr[2]) : 0
    p.complete = !!p.reply && !live
    // a world whose prompt is being worked on glows, and the glow breathes
    if (live && p !== planet) put(p.pos, STATUS.running, .55 * p.opacity * Math.min(1, p.grow * 2), planetRadius(p) * (6.5 + Math.sin(time * 4) * .9), 0, 3)
  }
  // is this point hidden by the planet you are in orbit round?
  const behind = p => {
    const C = planet.pos, dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2], L = Math.hypot(dx, dy, dz) || 1
    const ox = C[0] - eye[0], oy = C[1] - eye[1], oz = C[2] - eye[2], along = (ox * dx + oy * dy + oz * dz) / L
    return along > 0 && along < L && ox * ox + oy * oy + oz * oz - along * along < (PLANET_R * scale * .997) ** 2
  }
  const reveal = smooth((deep - .18) / .76)
  const inspect = level === 3 ? hover || focus : null
  const branch = inspect?.kind === 'agent' ? inspect : inspect?.up
  const cities = []
  const finale = finaleTime(planet?.reply, replay, now)
  if (planet) planet.finale = finale
  if (planet) for (const t of calls) {
    const st = taskStatus(t), run = st === 'running'
    const capital = t === planet.reply, village = t.city?.kind === 'village'
    const c = st === 'error' ? STATUS.error : st === 'stopped' ? STATUS.stopped : capital ? capitalColor : village ? villageColor : CAT[t.cat]
    const beat = run ? .5 + .5 * Math.sin(time * 4 + t.phase) : 0
    const active = t === focus || t === inspect || t === branch || (branch && t.up === branch)
    const growth = t.progress = replay ? smooth((replay.time - t.cue) / .35) : t.grow
    t.emphasis = lerp(t.emphasis ?? 1, active ? 1.45 : branch ? .32 : 1, ease)
    const gain = t.gain = reveal * growth * t.emphasis * (st === 'stopped' ? .36 : 1)
    t.scr = gain > .001 && !behind(t.pos) ? project(t.pos) : null
    t.px = t.scr ? Math.max(4, .013 * scale * cssPx / t.scr[2]) : 0
    if (t.city && (gain > .001 || t.formation)) {
      const formation = !replay && t.formation
      // Ordinary streets settle within the replay tail. The capital has its own clock.
      const elapsed = capital ? finale : formation ? (now - formation.at) / 1000 : replay ? (replay.time - t.cue) * 2 : 2
      const fade = smooth(elapsed / 1.35)
      const intensity = formation ? lerp(reveal * formation.gain, gain, fade) : gain
      const age = formation ? formation.age + elapsed : capital || replay ? 0 : 5
      cities.push({ city: t.city, color: c, gain: intensity, age, elapsed })
      if (elapsed >= 1.35 && !replay) t.formation = null
    }
    if (!t.scr) continue
    if (capital || village) {
      // The settlement itself is the marker. Keep a soft pool of light beneath it.
      const glow = capital ? .28 + .34 * Math.exp(-((finale - 2.16) ** 2) / .09) : .14
      put(t.pos, c, gain * glow, scale * (capital ? .15 : .046), t.phase, 5)
      continue
    }
    const size = scale * (t.kind === 'agent' ? .105 : t.up ? .052 : .076) * (1 + beat * .4)
    put(t.pos, c, gain * (.31 + beat * .45), size * 1.42, t.phase, 5)
    put(t.pos, c, gain * (1.55 + beat), size * .45, t.phase, 4)
  }

  const thinks = thinking()
  if (thinks !== thought.was) { thought.was = thinks; panels() }
  if (level !== 3 || replay) thought.live = null
  if (thinks && (!thought.live || thought.live.city.index !== focusP.nextIndex)) {
    const { next, nextIndex } = focusP
    const city = cityAt(focusP.world.key, nextIndex, next[0], next[1])
    thought.live = { id: 'thinking:' + nextIndex, city, grow: 0, age: 0, scr: null, k: -1 }
  }
  const live = thought.live
  if (live) {
    live.age += dt
    live.grow = lerp(live.grow, thinks ? 1 : 0, 1 - Math.exp(-dt * (thinks ? 4 : 5)))
    const offset = rotY(focusP.yaw, live.city.home)
    const at = focusP.pos.map((v, i) => v + scale * offset[i])
    live.scr = behind(at) ? null : project(at)
    if (!thinks && live.grow < .01) thought.live = null
    else cities.push({ city: live.city, color: CAT.reply, gain: live.grow * reveal, age: live.age, elapsed: -1 })
  }

  scene.render({
    time, dt, eye, dist: distance, pxScale, level, deep, clusters, focusC, focusP: planet, prompts, chain: calls, cities, scale, hover, status: STATUS, nSprite: o / 10,
    sun: level >= 2 && focusS ? { pos: focusS.pos, color: starColor(focusS), amt: sunAmt, live: focusS.session.status === 'running' } : null,
  })

  updateHover(now)
  drawHud(now)
}
const thought = { live: null, was: false }
let busy = false, frameDt = .016
// Is Claude thinking in the prompt on screen? Its turn is under way, it is the newest prompt, and nothing
// it started is still running. A turn left hanging by a session that has since gone quiet does not count.
function thinking() {
  if (replay || level !== 3 || !busy || !focusP || focusP.reply || focusP.interrupted || focusP.k !== 0 || chain.some(t => t.status === 'running')) return false
  if (focusS.session.status === 'running') return true
  let lastAt = focusP.at
  for (const t of chain) lastAt = Math.max(lastAt, t.endedAt || t.startedAt)
  return Date.now() - lastAt < 30000
}
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

// ───────────────────────── labels: only what belongs to the layer you are on
const F = (px, w = 600) => `${w} ${px}px ui-monospace, "SF Mono", Menlo, monospace`
const captions = new Map()
const keyOf = o => o && (o.id ?? o.project.path)
const clipText = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t)
const ago = ms => { const m = Math.floor(Math.max(0, ms) / 60000); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 2880 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d` }
const took = t => { const ms = (t.endedAt || Date.now()) - t.startedAt; return ms < 1000 ? `${Math.max(0, ms)}ms` : ms < 60000 ? `${t.endedAt ? (ms / 1000).toFixed(1) : Math.floor(ms / 1000)}s` : `${Math.floor(ms / 60000)}m${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}s` }
// A call's full text. Its row title is the first stretch of this wherever it can be, so that an opened
// row can carry on from where the title stops; otherwise the full text follows the title on a new line.
function wholeOf(t) {
  const d = t.detail || ''
  return d.startsWith(t.label) ? d : d ? `${t.label}\n${d}` : t.label
}
// An opened row is one line. If its title does not fit, it is cut at the last space that does, and
// what was cut off is moved to the front of the text beneath it.
let glyphWidth = 0
function fitOpened(r) {
  const what = r && r.querySelector('.what'), next = r && r.nextElementSibling
  if (!what || !next || !next.classList.contains('more')) return
  if (what.scrollWidth > what.clientWidth + 1) {
    if (!glyphWidth) { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(what).font; glyphWidth = c.measureText('M'.repeat(40)).width / 40 }
    const text = what.textContent, room = Math.max(8, Math.floor(what.clientWidth / glyphWidth) - 1)
    let cut = text.lastIndexOf(' ', room); if (cut < room * .5) cut = room
    const rest = next.firstChild.textContent
    what.textContent = text.slice(0, cut).trimEnd()
    next.firstChild.textContent = text.slice(cut).trim() + (rest ? (next.dataset.cont ? ' ' : '\n') + rest : '')
  }
  next.style.display = next.firstChild.textContent ? '' : 'none'
}
// what a prompt led to: its calls and agents, or just an answer when Claude used no tools
const did = p => p.interrupted ? 'interrupted' : p.reply && !p.calls && !p.agents ? 'answered' : (p.calls || p.agents ? `${plural(p.calls || 0, 'call')}${p.agents ? ` · ${plural(p.agents, 'agent')}` : ''}` : promptLive(p) ? 'thinking' : 'no reply')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// Caption dimensions depend only on the viewport. The two columns share a
// vertical layout, with extra space reserved for an inspected object.
function captionText(o, latest) {
  if (level === 0) {
    const status = o.waiting ? 'waiting' : o.running ? 'running' : 'done'
    return [o.project.name, plural(o.project.sessions.length, 'session') + (status === 'done' ? '' : status === 'waiting' ? ' · needs you' : ' · running'), STATUS_CSS[status]]
  }
  if (level === 1) {
    const s = o.session
    return [s.title, s.status === 'done' ? ago(Date.now() - s.ranAt) : s.status === 'waiting' ? 'needs you' : 'running', STATUS_CSS[s.status]]
  }
  if (level === 2) {
    const live = promptLive(o)
    if (o.reply && !live) return [o.text, 'Complete' + (o.failed ? ' · ' + o.failed + ' failed' : ''), GOLD]
    return [o.text, did(o) + (o.failed ? ' · ' + o.failed + ' failed' : live ? ' · running' : ''), o.failed ? STATUS_CSS.error : live ? STATUS_CSS.running : STATUS_CSS.done]
  }
  if (o === thought.live) return ['Claude is thinking', 'Next site', '#ffcc87']
  if (o === focusP.reply && focusP.finale >= CAPTION_AT) return ['RESPONSE COMPLETE', o.label || o.detail || 'Reply', GOLD]
  const prefix = o === focus ? 'SELECTED  ' : o === latest ? (replay ? 'REPLAY  ' : 'LATEST  ') : ''
  return [prefix + toolName(o.name), o.label || taskStatus(o), taskStatus(o) === 'error' ? STATUS_CSS.error : CAT_CSS[o.cat]]
}

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
function captionStyle(c) {
  const o = c.o, selected = o === focus
  const waiting = level === 0 ? !!o.waiting : level === 1 && o.session.status === 'waiting'
  const running = level === 0 ? !!o.running : level === 1 ? o.session.status === 'running'
    : level === 2 ? promptLive(o) : o !== thought.live && taskStatus(o) === 'running'
  const color = waiting ? STATUS_CSS.waiting : running ? STATUS_CSS.running
    : selected || o === hover ? '#86dcff' : c.text[2]
  // Numbers follow the project and session lists, then the prompt chronology.
  const number = level < 2 ? o.rank + 1 : prompts.length - o.k
  const code = level < 3 ? 'GSP'[level] + '-' + String(number).padStart(2, '0') : ''
  const age = level === 0 && o.project.lastAt ? ago(Date.now() - o.project.lastAt) : ''
  const volume = level === 0 ? o.project.sessions.length / largestProject : 0
  let detail = ''
  if (selected) {
    if (level === 0) detail = `Running ${o.running} · Waiting ${o.waiting}`
    else if (level === 1) detail = o.session.ranAt ? new Date(o.session.ranAt).toLocaleDateString() + ' · ' + hms(o.session.ranAt) : 'No recorded run'
    else if (level === 2) detail = (o.at ? hms(o.at) + ' · ' : '') + (o.reply && !running ? did(o) : plural(o.failed || 0, 'failure'))
    else detail = [o.cat, taskStatus(o), o.startedAt && !replay ? took(o) : ''].filter(Boolean).join(' · ')
  }
  return { selected, code, detail, volume, age, color, running, waiting }
}

function mapLabels(objects, latest = null) {
  const width = Math.min(218, Math.floor(W * .27)), height = 38, gap = height + 14
  const inset = Math.min(36, Math.round(W * .035)), top = 3 + gap / 2, bottom = H - 23 - gap / 2
  const capacity = Math.max(1, Math.min(5, 1 + Math.floor((bottom - top) / gap)))
  const columns = [[], []]
  const inside = o => o?.scr && o.grow > .1 && o.scr[0] > 0 && o.scr[0] < W && o.scr[1] > 0 && o.scr[1] < H - 21
  const busy = o => level === 0 ? o.running || o.waiting : level === 1 ? o.session.status !== 'done' : level === 2 && promptLive(o)
  const remaining = columns.map(() => Math.max(1, capacity - 1))
  const pinnedCall = level === 3 ? focus : null
  const capital = level === 3 && focusP.finale >= CAPTION_AT ? focusP.reply : null
  const pinned = o => o === pinnedCall || o === capital
  const priority = o => o === pinnedCall ? -2 : o === capital ? -1 : o === hover ? 0 : o === focus ? 1 : busy(o) ? 2 : 3
  const order = labelOrder(level, priority, o => !!captions.get(keyOf(o))?.base)
  const visible = objects.filter(o => pinned(o) || inside(o)).sort(order)
  const zones = [[], []]
  if (level < 3) for (const o of visible) {
    if (!busy(o) && !(level === 0 && o.inFrame)) continue
    const [x, y] = o.scr
    const radius = level === 0 ? Math.max(23, o.scrR) + 9 : o.px + 10
    const clearance = radius + gap / 2
    if (x - radius < inset + width) zones[0].push([y - clearance, y + clearance])
    if (x + radius > W - inset - width) zones[1].push([y - clearance, y + clearance])
  }
  for (const c of captions.values()) c.wanted = false
  for (const o of visible) {
    const key = keyOf(o), old = captions.get(key), attached = inside(o)
    // Keep the selected caption when its light turns behind the planet.
    // Only the leader needs a visible endpoint.
    const point = attached ? o.scr : old?.point ?? [W * .35, H / 2]
    const x = point[0]
    // A band around the middle keeps a drifting object on the same side.
    const center = level === 3 ? focusP.scr?.[0] ?? W / 2 : W / 2
    // A caption using the opposite column must stay under the pointer.
    const band = level === 3 ? 14 : W * (priority(o) < 2 ? .15 : .055)
    let side = old && (pinned(o) || Math.abs(x - center) < band) ? old.side : Number(x >= center)
    const base = priority(o) >= 2 || !!old?.base
    if (level === 3 && columns[side].length >= capacity) side = 1 - side
    if (level !== 3 && base) side = labelSide(side, x - center, W, remaining)
    const column = columns[side]
    // Keep the body itself accessible when it passes under a caption column.
    const under = Math.min(x, W - x) < inset + width + 12
    if (under && priority(o) > 2 && level !== 3) continue
    if (old && old.side !== side && old.alpha > .05) continue
    if (column.length >= capacity || (base && remaining[side] <= 0)) continue
    remaining[side] = Math.min(remaining[side] - Number(base), capacity - column.length - 1)
    const c = old || { alpha: 0, accent: 0 }
    const targetY = point[1] + (under ? (point[1] < H / 2 ? gap : -gap) : 0)
    Object.assign(c, { o, side, base, targetY, wanted: true, point, attached, text: captionText(o, latest) })
    captions.set(key, c); column.push(c)
  }
  for (const [side, column] of columns.entries()) {
    // Pack regular captions first. Leave a free spot so a hover does not
    // displace an entire column, especially while the pointer is on a caption.
    const base = column.filter(c => c.base).sort((a, b) => a.targetY - b.targetY)
    let y = capacity > 1 && level !== 3 ? top + gap : top
    for (const c of base) { c.goal = Math.max(c.targetY, y); y = c.goal + gap }
    y = bottom
    for (let i = base.length - 1; i >= 0; i--) {
      base[i].goal = Math.min(base[i].goal, y)
      y = base[i].goal - gap
    }
    const occupied = base.map(c => c.goal)
    for (const c of column) {
      if (!c.base) {
        const target = Math.min(bottom, Math.max(top, c.targetY))
        const slots = [target, top, bottom, ...occupied.flatMap(v => [v - gap, v + gap])]
        const free = slots.filter(v => v >= top && v <= bottom && occupied.every(other => Math.abs(other - v) >= gap - .1))
        c.goal = free.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0] ?? top
        occupied.push(c.goal)
      }
    }
    // The column is in priority order. Give active labels first choice of clear space.
    const reserved = zones[side]
    const crowded = reserved.length > 0
    for (const c of column) {
      if (crowded) {
        const slot = clearSlot(c.goal, top, bottom, reserved)
        if (slot === null && priority(c.o) > 1) c.wanted = false
        c.goal = slot ?? c.goal
        if (c.wanted) reserved.push([c.goal - gap, c.goal + gap])
      }
      c.y = lerp(c.y ?? c.goal, c.goal, 1 - Math.exp(-frameDt * 11))
    }
  }
  const layerAlpha = level === 3 ? smooth((deep - .78) / .22) : level === 2 ? 1 - smooth(deep / .55) : 1
  const drawn = [], entries = [...captions.values()]
  for (const [key, c] of captions) {
    const on = c.wanted, lit = c.o === hover || c.o === focus || level === 3
    // If a slot is being reused, fade out its old text before painting new text.
    const blocked = on && c.o !== pinnedCall && entries.some(other => other !== c && other.side === c.side &&
      Math.abs(other.y - c.y) < height + 2 && other.alpha > .08 && (!other.wanted || priority(other.o) < priority(c.o)))
    c.alpha = lerp(c.alpha, on && !blocked ? 1 : 0, 1 - Math.exp(-frameDt * (on ? 10 : 15)))
    c.accent = lerp(c.accent, lit ? 1 : 0, 1 - Math.exp(-frameDt * 11))
    if (!on && c.alpha < .012) { captions.delete(key); continue }
    const opacity = layerAlpha * c.alpha * smooth(c.o.grow * 2)
    if (opacity < .01) continue
    const left = c.side ? W - inset - width : inset, edge = c.side ? left : left + width
    const pulse = reduceMotion.matches || replay ? -1 : (performance.now() - (c.o.signalAt ?? -Infinity)) / 620
    const item = { c, left, edge, opacity, pulse, ...captionStyle(c) }
    drawn.push(item)
    if (c.attached) drawLeader(ctx, item)
  }
  // Draw all plates above all leaders. Keep the hit area in sync with expanded telemetry.
  for (const item of drawn) {
    const { c, left, opacity, selected } = item
    const h = selected ? height + 13 : height
    drawCaption(ctx, item, width, h, F, reduceMotion.matches)
    if (c.wanted && c.o !== thought.live && opacity > .3) labelRects.push({ x: left, y: c.y - h / 2, w: width, h, hit: c.o })
  }
  ctx.globalAlpha = 1
}
// Reticles. What a click has marked wears a gunsight: a broken ring with a tick through each gap that
// stops well short of the middle, and two finer broken rings turning round it, one each way. It
// closes in from wide when it locks on, and opens out as it lets go. What the pointer is merely over
// gets four plain corners.
const marks = new Map() // thing → { f: how locked, h: how hovered, at: when it locked, on }
const arcs = (x, y, r, n, span, turn) => { for (let i = 0; i < n; i++) { const a = turn + i * 6.2832 / n; ctx.beginPath(); ctx.arc(x, y, r, a - span / 2, a + span / 2); ctx.stroke() } }
function reticles(now) {
  const lock = focus || (level === 3 && tasks.get(selected)) || null
  for (const o of [lock, hover]) if (o && !marks.has(o)) marks.set(o, { f: 0, h: 0, at: now, on: false })
  ctx.lineCap = 'butt'
  for (const [o, m] of marks) {
    const f = o === lock, h = o === hover && !f
    if (f && !m.on) m.at = now
    m.on = f
    m.f = lerp(m.f, f ? 1 : 0, 1 - Math.exp(-frameDt * (f ? 12 : 6))); m.h = lerp(m.h, h ? 1 : 0, 1 - Math.exp(-frameDt * (h ? 16 : 8)))
    if (!f && !h && m.f < .02 && m.h < .02) { marks.delete(o); continue }
    if (!o.scr) continue
    const [x, y] = o.scr, R = o.type === 'cluster' ? Math.max(22, o.scrR * .95) : Math.max(11, (o.px || 0) + 7)
    // Active objects already carry motion. Place the selection outside their status marks.
    if (o.tracker || reduceMotion.matches) {
      ctx.save(); ctx.translate(x, y)
      brackets(ctx, R + (o.type === 'cluster' ? 15 : 8), '#98e3ff', Math.max(m.f, m.h * .62))
      ctx.restore()
      continue
    }
    if (o.type === 'task') {
      if (level === 3) ringAt(o.scr, R + (1 - m.f) * 2, CAT[o.cat], Math.max(m.f, m.h * .68), 1.2)
      continue
    }
    if (m.h > .02) { ctx.strokeStyle = `rgba(200,220,255,${.75 * m.h})`; ctx.lineWidth = 1.2; arcs(x, y, R + (1 - m.h) * 5, 4, .5, .7854) }
    if (m.f < .02) continue
    const t = (now - m.at) / 1000, u = Math.min(1, t / .42), back = 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2 // closes in a little too far, then settles
    const open = f ? (1 - back) * 30 : (1 - m.f) * 16, r = R + 3 + open, a = m.f, swing = f ? (1 - u) ** 2 * 1.6 : 0
    ctx.strokeStyle = `rgba(150,225,255,${.95 * a})`; ctx.lineWidth = 1.6
    arcs(x, y, r, 4, 1.12, .7854 + swing)
    // the ticks slide in through the gaps
    const reach = Math.min(7, r * .3), out = f ? (1 - u) ** 2 * 22 : (1 - m.f) * 10
    ctx.beginPath()
    for (let i = 0; i < 4; i++) { const cx = Math.cos(i * 1.5708 + swing), cy = Math.sin(i * 1.5708 + swing); ctx.moveTo(x + cx * (r - reach + out), y + cy * (r - reach + out)); ctx.lineTo(x + cx * (r + 8 + out), y + cy * (r + 8 + out)) }
    ctx.stroke()
    ctx.strokeStyle = `rgba(150,225,255,${.5 * a})`; ctx.lineWidth = 1
    arcs(x, y, r + 5.5, 3, .8, now * .00045 - swing * 2)
    ctx.strokeStyle = `rgba(150,225,255,${.32 * a})`
    arcs(x, y, r + 10, 2, .34, -now * .0007); arcs(x, y, r + 10, 2, .06, -now * .0007 + .3)
    // a flash runs outward as it locks
    if (f && t < .7) { const q = t / .7; ctx.strokeStyle = `rgba(190,240,255,${.6 * (1 - q) ** 2})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, R + 3 + q * 36, 0, 6.2832); ctx.stroke() }
  }
}
function ringAt(scr, r, color, a, w = 1) { ctx.strokeStyle = `rgba(${css(color)},${a})`; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(scr[0], scr[1], Math.max(0, r), 0, 6.2832); ctx.stroke() }

function drawHud(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H)
  labelRects = []

  // a ring where a session just made a call
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i], t = (now - r.at) / 1200
    if (t > 1) { rings.splice(i, 1); continue }
    if (r.node.scr) ringAt(r.node.scr, r.node.px + 4 + t * 34, r.color, Math.min(1, t * 7) * (1 - t) * .7)
  }

  const still = reduceMotion.matches
  if (level === 0) {
    for (const c of clusters) track(ctx, c, level, now, c.running, c.waiting, false, false, still)
  } else if (level === 1) {
    for (const n of focusC.nodes) {
      const status = n.session.status
      track(ctx, n, level, now, Number(status === 'running'), status === 'waiting', false, false, still)
    }
  } else if (level === 2) {
    for (const p of prompts) {
      const live = promptLive(p)
      track(ctx, p, level, now, Number(live), false, !live && p.failed && !p.reply, live && !p.running, still, 1 - deep)
    }
  } else {
    for (const call of chain) {
      if (replay && call.cue > replay.time) continue
      const st = taskStatus(call)
      track(ctx, call, level, now, Number(st === 'running'), false, st === 'error', false, still || !!replay && !replay.playing, deep)
    }
    if (thought.live) track(ctx, thought.live, level, now, 1, false, false, true, still, deep)
  }
  reticles(now) // selection and hover sit outside the activity marks, under the labels

  if (level === 0) mapLabels(clusters)
  else if (level === 1) mapLabels(focusC.nodes)
  else if (level === 2) mapLabels(prompts)
  else {
    const latest = replay ? chain[replay.count - 1] : chain.find(t => !t.up && t.k === 0)
    const primary = focus || (latest === focusP.reply && focusP.finale < CAPTION_AT ? null : latest)
    const shown = primary ? [primary] : []
    if (focusP.reply && focusP.finale >= CAPTION_AT && focusP.reply !== primary) shown.push(focusP.reply)
    if (hover && !shown.includes(hover)) shown.push(hover)
    if (thought.live) shown.push(thought.live)
    mapLabels(deep > .78 ? shown : [], latest)
  }

  // key: what the colours on this layer mean
  const key = level === 3 ? [['read', CAT_CSS.read], ['write', CAT_CSS.write], ['shell', CAT_CSS.shell], ['agent', CAT_CSS.agent], ['web', CAT_CSS.web], ['mcp', CAT_CSS.mcp], ['other', CAT_CSS.other], ['note', '#ffe7c5'], ['complete', GOLD], ['failed', STATUS_CSS.error], ['running', STATUS_CSS.running], ['· auroras show agent calls', '']]
    : level === 2 ? [['being worked on', STATUS_CSS.running], ['complete', GOLD], ['fracture · failed call', STATUS_CSS.error], ['· newest prompts orbit closest', '']]
    : [['running', STATUS_CSS.running], ['needs you', STATUS_CSS.waiting], [level === 0 ? '· one galaxy per project' : '· one star per session', '']]
  ctx.font = F(9); ctx.textBaseline = 'middle'
  let kx = 10
  for (const [name, color] of key) {
    if (color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(kx + 3, H - 12, 3, 0, 6.2832); ctx.fill(); kx += 10 }
    ctx.fillStyle = '#8fa3d0'; ctx.fillText(name, kx, H - 11.5); kx += ctx.measureText(name).width + 12
  }
}

// ───────────────────────── everything outside the map follows the layer too
const feed = [] // activity pings from every session: { at, appId, tool }
const el = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s }
const row = (cls, ...kids) => { const r = document.createElement('div'); r.className = `row ${cls}`; r.append(...kids); return r }
// Rows are redrawn as things change, so a row acts on press and by key: a redraw between press and release loses nothing.
let rowActs = new Map()
const press = (r, key, fn) => { r.dataset.k = key; rowActs.set(key, fn) }
for (const id of ['term', 'list']) $(id).addEventListener('pointerdown', e => { const r = e.target.closest('[data-k]'); if (r) rowActs.get(r.dataset.k)?.() })
const hms = at => new Date(at).toTimeString().slice(0, 8)
const GLYPH = { running: '▶', done: '✓', error: '✗', stopped: '▪', waiting: '◆' }
const instruments = {
  running: 'M1 12h5l4-9 4 18 4-9h5',
  waiting: 'M12 1 23 12 12 23 1 12Z M12 7v6m0 3v1',
  projects: 'M2 2h8v8H2z M14 2h8v8h-8z M2 14h8v8H2z M14 14h8v8h-8z',
  sessions: 'M12 2 23 8 12 14 1 8Z M2 12l10 6 10-6 M2 16l10 6 10-6',
  active: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l5 3',
  prompts: 'M2 3h20v14H9l-6 5V3 M7 8l3 3-3 3 M13 14h4',
  calls: 'M8 5 1 12l7 7 M16 5l7 7-7 7 M14 3l-4 18',
  failed: 'M12 2 23 21H1Z M12 9v5m0 3v1',
  agents: 'M9 2h6v6H9z M2 16h6v6H2z M16 16h6v6h-6z M12 8v4H5v4 M12 12h7v4',
}
function tab(i, kind, value) {
  const t = $('t' + i)
  if (t.dataset.kind !== kind) {
    t.dataset.kind = kind
    const label = { waiting: 'needs you', active: 'last active', calls: 'tool calls' }[kind] || kind
    const color = { running: 'run', waiting: 'wait', failed: 'err', agents: 'agent' }[kind]
    t.style.setProperty('--c', color ? 'var(--' + color + ')' : '')
    t.classList.toggle('alert', !!color)
    // Only fixed instrument paths and labels go into the markup.
    t.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="${instruments[kind]}"/></svg><span>${label.toUpperCase()}<strong></strong></span>`
  }
  t.classList.toggle('zero', value === 0)
  const number = t.querySelector('strong'), display = String(value).padStart(2, '0')
  if (number.textContent !== display) number.textContent = display
}

// Each session appears once, on the day it last ran. Use local calendar days across DST.
function activityPlot(nodes) {
  const days = Array(30).fill(0), now = new Date()
  const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
  const start = day(now) - 29
  for (const n of nodes) {
    const i = day(new Date(n.session.ranAt)) - start
    if (i >= 0 && i < days.length) days[i]++
  }
  const max = Math.max(1, ...days)
  plot('LAST RUN', '30 DAYS', days.map((count, i) => {
    const bar = el(count ? '' : 'empty', '')
    bar.style.height = 100 * count / max + '%'
    bar.title = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 29).toLocaleDateString() + ' · ' + plural(count, 'session')
    return bar
  }))
}

function plot(label, unit, bars) {
  const header = $('plot-label'), graph = $('bars')
  if (header.firstChild?.textContent !== label || header.lastChild?.textContent !== unit) {
    const b = document.createElement('b')
    b.textContent = unit
    header.replaceChildren(label, b)
  }
  graph.classList.toggle('mix', label === 'TOOL MIX')
  const box = document.createElement('div')
  box.append(...bars)
  if (box.innerHTML !== graph.innerHTML) graph.replaceChildren(...box.childNodes)
}

// the strip of sessions at work: those waiting on you first, then those running
function drawActive() {
  const box = document.createElement('div')
  const live = sessions.filter(n => n.session.status !== 'done').sort((a, b) => (a.session.status === 'waiting' ? 0 : 1) - (b.session.status === 'waiting' ? 0 : 1) || a.cluster.project.name.localeCompare(b.cluster.project.name) || (a.id < b.id ? -1 : 1))
  box.append(el('lead', `ACTIVE ${live.length}`))
  if (!live.length) box.append(el('none', 'no session is running or waiting on you'))
  for (const n of live) {
    const s = n.session, c = document.createElement('div')
    c.className = `chip ${s.status}${n === focusS ? ' here' : ''}`; c.dataset.k = n.id
    c.style.setProperty('--c', STATUS_CSS[s.status]); c.title = `${n.cluster.project.name} › ${s.title}`
    c.append(el('dot', s.status === 'waiting' ? '◆' : '●'), el('proj', n.cluster.project.name), el('name', s.title), el('st', s.status === 'waiting' ? 'needs you' : 'running'))
    box.append(c)
  }
  if ($('active').innerHTML !== box.innerHTML) $('active').replaceChildren(...box.childNodes)
}
$('active').addEventListener('pointerdown', e => { const c = e.target.closest('[data-k]'), n = c && byId.get(c.dataset.k); if (n) jumpTo(n) })

function chrome() {
  drawActive()
  const crumbs = $('crumbs'); crumbs.textContent = ''
  const crumb = (text, fn, here) => { const s = el(here ? 'here' : 'c', text); if (fn && !here) s.addEventListener('click', fn); crumbs.append(el('', '›'), s) }
  crumb('all projects', () => go(0), level === 0)
  if (level >= 1) crumb(focusC.project.name, () => go(1, focusC), level === 1)
  if (level >= 2) crumb(clipText(focusS.session.title, level === 2 ? 40 : 26), () => go(2, focusS), level === 2)
  if (level === 3) crumb(clipText(focusP.text, 34), null, true)
  const btn = $('act')
  $('pstate').textContent = ['1/4 · UNIVERSE · PROJECTS', '2/4 · GALAXY · SESSIONS', '3/4 · SOLAR SYSTEM · PROMPTS', `4/4 · PLANET · ${focusP?.world?.name.toUpperCase() ?? ''}`][level]
  $('hint').textContent = ['double-click or zoom into a galaxy', 'double-click or zoom into a star · esc: back', 'double-click or zoom into a planet · enter: open in Claude · esc: back', 'click a light for details · drag to orbit · esc: back'][level]
  if (level === 0) { btn.hidden = true; $('ptext').textContent = clusters.length ? 'all projects' : '' }
  else if (level === 1) { btn.hidden = false; btn.textContent = 'NEW SESSION +'; btn.onclick = () => api('/new', { path: focusC.project.path }); $('ptext').textContent = `${focusC.project.parent}/${focusC.project.name}` }
  else { btn.hidden = false; btn.textContent = 'OPEN IN CLAUDE ↗'; btn.onclick = () => openSession(focusS); $('ptext').textContent = level === 2 ? focusS.session.title : focusP.text }
  $('empty').style.display = clusters.length ? 'none' : 'grid'
  $('empty').textContent = 'NO SESSIONS YET'
  panels()
}

let panelsQueued = false, pinned = null, pinnedAt = null
function panels() { if (panelsQueued) return; panelsQueued = true; requestAnimationFrame(() => { panelsQueued = false; drawPanels() }) }
function drawPanels() {
  // built off screen and swapped in only if something differs, so an update that changes nothing repaints nothing
  playbackControls()
  const term = document.createElement('div'), list = document.createElement('div'); rowActs = new Map()
  const text = (id, ...kids) => { const box = document.createElement('div'); box.append(...kids); if ($(id).innerHTML !== box.innerHTML) $(id).replaceChildren(...box.childNodes) }
  const since = (cls, t) => { if (replay) return el(cls, 'running'); const s = el(cls, `${took(t)}…`); s.dataset.since = t.startedAt; return s }
  const pingRows = keep => {
    for (const f of feed.filter(keep).slice(-13)) {
      const n = byId.get(f.appId); if (!n) continue
      term.append(row('', el('t', hms(f.at)), el(`tool ${catOf(f.tool)}`, toolName(f.tool)), el('what', n.session.title), el('meta', n.cluster.project.name)))
    }
    if (!term.childElementCount) term.append(row('', el('t', 'no tool calls yet: this fills in as sessions with the mod loaded work')))
  }
  // the log of calls: newest at the bottom; output under the selected call, else under the last few that finished
  logHover = null
  const callRow = (r, prefix, t) => {
    r.onpointerenter = () => { logHover = t; wake() }
    r.onpointerleave = () => { logHover = null }
    press(r, prefix + t.id, () => {
      // A second press collapses the log detail without unpinning the caption.
      if (selected === t.id) { selected = null; panels() }
      else mark(t)
    })
  }
  const taskRows = all => {
    // The same rows whether or not one is open, so opening a call moves nothing above it. (A call
    // picked on the map that is older than these is shown with its neighbours instead.)
    const sel = tasks.get(selected), at = sel ? all.indexOf(sel) : -1
    const shown = at >= 0 && at < all.length - 16 ? all.slice(Math.max(0, at - 7), at + 9) : all.slice(-16)
    const withOut = new Set(all.filter(t => taskStatus(t) !== 'running' && t.output && t.kind !== 'agent').slice(-2).map(t => t.id))
    for (const t of shown) {
      const s = taskStatus(t), a = agentOf(t), open = t === sel && at >= 0
      const r = row(`p${open ? ' sel' : ''}`, el('t', hms(t.startedAt)), el(`g ${s}`, GLYPH[s]), el(`tool ${t.cat ??= catOf(t.name)}`, toolName(t.name)), el('what', t.label))
      if (a) r.append(el('who', `← ${a.label}`))
      r.append(s === 'running' ? since('meta running', t) : el(`meta ${s}`, s === 'stopped' ? 'stopped' : took(t)))
      if (level === 3) callRow(r, 't', t)
      term.append(r)
      // the whole of what the row is about: its title is the start of this, and may stop part-way
      const whole = wholeOf(t), more = whole.length > t.label.length
      if (more && !open) r.querySelector('.what').textContent = t.label + ' …'
      if (open) {
        // Opened, under its row: the text carries on from exactly where the row leaves off (the row is
        // cut between words), then everything the call returned. Nothing is shown twice, nothing is cut.
        const rest = whole.slice(t.label.length), next = row('more full', el('', rest.trim()))
        next.dataset.cont = /^[^\n]*\S/.test(rest) && !rest.startsWith('\n') ? '1' : ''
        term.append(next)
        if (s !== 'running' && t.output) for (const line of t.output.split('\n')) term.append(row(`out full${s === 'error' ? ' bad' : ''}`, el('', line)))
      } else if (withOut.has(t.id) && t.output) for (const line of t.output.split('\n').slice(0, 2)) term.append(row(`out${s === 'error' ? ' bad' : ''}`, el('', line)))
    }
  }
  const tally = all => {
    const counts = Object.keys(CAT).map(c => [c, all.filter(t => (t.cat ??= catOf(t.name)) === c).length]).filter(x => x[1])
    const tools = counts.filter(([c]) => c !== 'reply' && c !== 'agent')
    plot('TOOL MIX', tools.length ? 'BY TYPE' : 'NO CALLS', tools.map(([c, n]) => {
      const bar = el(c, '')
      bar.style.flex = n
      bar.style.background = 'currentColor'
      bar.title = c + ' · ' + n
      return bar
    }))
    return counts.map(([c, n]) => { const s = el('', ''); s.append(el(c, c), ` ${n}`); return s })
  }
  let foot = []
  if (level === 0) {
    const run = sessions.filter(n => n.session.status === 'running').length, wait = sessions.filter(n => n.session.status === 'waiting').length
    tab(0, 'running', run); tab(1, 'waiting', wait); tab(2, 'projects', clusters.length); tab(3, 'sessions', sessions.length)
    activityPlot(sessions)
    text('h-term', 'activity ', el('', '# tool calls across every session'))
    pingRows(() => true)
    text('h-list', 'galaxies ', el('', '# projects, newest first'))
    for (const c of clusters.slice().sort((a, b) => b.project.lastAt - a.project.lastAt)) {
      const r = row('p', el('g', '●'), el('name', c.project.name), el('meta', plural(c.project.sessions.length, 'session')))
      const volume = el('volume', '')
      volume.style.setProperty('--fill', 100 * c.project.sessions.length / largestProject + '%')
      volume.title = 'Sessions relative to the largest project (' + largestProject + ')'
      r.firstChild.style.color = `rgb(${css(c.tint)})`
      if (c.waiting) r.append(el('waiting', `◆ ${c.waiting}`)); if (c.running) r.append(el('running', `● ${c.running}`))
      r.append(volume, el('t', c.project.lastAt ? ago(Date.now() - c.project.lastAt) : 'new'))
      press(r, c.project.path, () => go(1, c)); list.append(r)
    }
  } else if (level === 1) {
    const c = focusC
    tab(0, 'running', c.running); tab(1, 'waiting', c.waiting); tab(2, 'sessions', c.project.sessions.length); tab(3, 'active', c.project.lastAt ? ago(Date.now() - c.project.lastAt) : 'never')
    activityPlot(c.nodes)
    text('h-term', `activity --project ${c.project.name} `, el('', '# tool calls in this project'))
    pingRows(f => byId.get(f.appId)?.cluster === c)
    text('h-list', 'stars ', el('', '# sessions, newest first · click one for its prompts'))
    for (const n of c.nodes) {
      const s = n.session
      const r = row('p', el(`g ${s.status}`, s.status === 'running' ? '●' : s.status === 'waiting' ? '◆' : '·'), el('name', s.title), el(`meta ${s.status}`, s.status === 'done' ? '' : s.status === 'waiting' ? 'needs you' : 'running'), el('t', ago(Date.now() - s.ranAt)))
      press(r, n.id, () => go(2, n)); list.append(r)
    }
  } else if (level === 2) {
    const all = [...tasks.values()].sort((a, b) => a.startedAt - b.startedAt)
    const run = all.filter(t => taskStatus(t) === 'running').length, bad = all.filter(t => t.status === 'error').length
    tab(0, 'running', run); tab(1, 'prompts', prompts.length); tab(2, 'calls', all.filter(t => t.kind !== 'agent' && catOf(t.name) !== 'reply').length); tab(3, 'failed', bad)
    text('h-term', 'tasks --follow ', el('', '# every call in this session, as it happens'))
    if (!all.length) term.append(row('', el('t', watchState === 'missing' ? 'no transcript found for this session' : watchState === 'loading' ? 'reading the transcript…' : 'no tool calls in this session yet')))
    taskRows(all); foot = tally(all)
    text('h-list', 'planets ', el('', '# prompts, newest first · click one for what it set off'))
    for (const p of prompts.slice().reverse()) {
      const live = promptLive(p)
      const r = row('p', el(`g ${live ? 'running' : p.failed ? 'error' : 'done'}`, live ? '▶' : p.failed ? '✗' : '·'), el('name', p.text), el('meta', did(p)), el('t', hms(p.at)))
      press(r, 'p' + p.id, () => go(3, p)); list.append(r)
    }
    if (!prompts.length) list.append(row('', el('t', watchState === 'loading' ? 'reading the transcript…' : 'no prompts found')))
  } else {
    const visible = replay ? chain.slice(0, replay.count) : chain
    const st = visible.map(taskStatus), count = v => st.filter(x => x === v).length
    const agents = visible.filter(t => t.kind === 'agent'), calls = visible.filter(t => t.kind !== 'agent' && t.cat !== 'reply').length
    tab(0, 'running', count('running')); tab(1, 'agents', agents.length); tab(2, 'calls', calls); tab(3, 'failed', count('error'))
    text('h-term', replay ? 'replay ' : 'tasks --prompt ', el('', '# each call this prompt set off, its state and what it returned'))
    if (!chain.length) term.append(row('', el('t', thought.was ? 'nothing yet: Claude is still thinking' : 'nothing recorded for this prompt')))
    taskRows(visible); foot = tally(visible)
    if (thought.was) term.append(row('', el('t', hms(Date.now()).slice(0, 5) + '   '), el('g other', '…'), el('what', 'thinking')))
    text('h-list', 'branches ', el('', '# main thread and agent calls'))
    const mine = visible.filter(t => t.kind !== 'agent' && !t.up && t.cat !== 'reply'), mineLive = mine.filter(t => taskStatus(t) === 'running').length
    list.append(row('', el(`g ${promptLive(focusP) ? 'running' : 'done'}`, '●'), el('name', 'main route'), el('meta', plural(mine.length, 'call')), el('running', mineLive ? `▶ ${mineLive}` : '')))
    for (const a of agents.slice().reverse()) {
      const s = taskStatus(a), kids = visible.filter(t => t.parent === a.id)
      const r = row(`p${a.id === selected ? ' sel' : ''}`, el(`g ${s}`, GLYPH[s]), el('name', `${'  '.repeat(a.depth)}${a.label || 'agent'}`), el('t', a.agentType), el('meta', plural(kids.length, 'call')), s === 'running' ? since('running', a) : el(s, took(a)))
      callRow(r, 'a', a); list.append(r)
    }
    if (!agents.length) list.append(row('', el('t', 'no agents spawned')))
  }
  // The log keeps its place: the row you opened (or just closed) stays exactly where it was and what
  // it reveals unfolds beneath it. With nothing open, the log follows the newest call.
  const T = $('term'), key = selected ? 't' + selected : pinned, find = () => (key ? [...T.children].find(r => r.dataset.k === key) : null)
  const was = find(), top = was ? was.getBoundingClientRect().top : null
  text('f-term', ...foot); text('term', ...term.childNodes); text('list', ...list.childNodes)
  const now = find()
  if (selected) fitOpened(now)
  if (now && top !== null) T.scrollTop += now.getBoundingClientRect().top - top
  else if (now) now.scrollIntoView({ block: 'nearest' })
  else T.scrollTop = T.scrollHeight
  // closing a call leaves the log where it is; it goes back to following once a newer call arrives
  const newest = T.lastElementChild && T.lastElementChild.textContent
  if (selected) { pinned = 't' + selected; pinnedAt = newest } else if (pinned && newest !== pinnedAt) pinned = null
}

// ───────────────────────── live data
function onState(s) {
  wake()
  const pc = focusC && focusC.project.path, ps = focusS && focusS.id, first = !clusters.length // later updates leave your zoom alone
  build(Array.isArray(s.projects) ? s.projects : [])
  focusC = pc ? clusters.find(c => c.project.path === pc) || null : null
  focusS = ps ? byId.get(ps) || null : null
  // build() makes every galaxy anew, so what is marked or under the pointer is handed on to the new one,
  // ring and all; left on the old one, the ring would stay where that galaxy was and the view would leave it behind
  const again = o => {
    if (!o || o.type !== 'cluster') return o
    const c = clusters.find(c => c.project.path === o.project.path) || null, m = marks.get(o)
    marks.delete(o); if (c && m) marks.set(c, m)
    return c
  }
  focus = again(focus); hover = again(hover)
  for (const o of [...marks.keys()]) if (o.type === 'cluster' && !clusters.includes(o)) marks.delete(o)
  if (level >= 2 && !focusS) go(focusC ? 1 : 0, focusC)
  else if (level === 1 && !focusC) go(0)
  else { if (level === 0 && first) cam.tDist = overviewDist; if (level >= 2) recount(); chrome() }
}
function onActivity(e) {
  feed.push({ at: e.at, appId: e.appId, tool: e.label || e.kind }); if (feed.length > 200) feed.shift()
  const n = byId.get(e.appId)
  if (n && !e.replay && e.kind === 'tool') {
    wake()
    const now = performance.now()
    signal(n, now); signal(n.cluster, now)
  }
  if (level < 2) panels()
}
// the whole of a session, on zooming into it: its prompts unfurl from the centre, newest first
function onTasks(d) {
  if (!focusS || d.appId !== focusS.id) return
  wake()
  if (replay) {
    const incoming = d.items.filter(t => t.prompt === focusP.id)
    if (incoming.length !== chain.length || incoming.some(t => tasks.get(t.id)?.startedAt !== t.startedAt)) stopReplay()
  }
  const keep = new Map(prompts.map(p => [p.id, p])), had = tasks
  busy = !!d.busy
  tasks = new Map(d.items.map(t => { const old = had.get(t.id); return [t.id, old ? Object.assign(old, t) : t] }))
  prompts = (d.prompts || []).map(p => keep.get(p.id) ? Object.assign(keep.get(p.id), p) : body({ type: 'prompt', ...p }))
  layoutPrompts(); recount('all'); watchState = 'ready'
  if (cam.flight?.waitFor === focusS.id) {
    cam.flight.waitFor = null
    cam.flight.start = performance.now()
    if (prompts.length) {
      // Historical prompts already have orbits. Starting their springs at
      // the star would pull the camera off course even with a single flight.
      for (const p of prompts) {
        p.rel = p.home.slice()
        stepBody(p, 0, focusS.pos)
      }
      const destination = prompts.at(-1)
      go(3, destination)
      // A direct jump skipped the system, so back out to its normal pitch.
      destination.approach.pitch = .72
      return
    }
  }
  for (const p of prompts) if (!keep.has(p.id)) p.wait = Math.min(1.2, p.k * .018)
  if (level === 3) { focusP = prompts.find(p => p.id === focusP.id) || null; if (focusP) buildChain(false); else return go(2, focusS) }
  chrome()
}
function onTask(d) {
  if (!focusS || d.appId !== focusS.id) return
  wake()
  const old = tasks.get(d.item.id)
  if (!old && d.item.name === 'Reply' && !d.item.parent) d.item.receivedAt = performance.now()
  if (old) Object.assign(old, d.item); else tasks.set(d.item.id, d.item)
  recount(d.item.prompt)
  if (!old && d.item.kind === 'tool' && catOf(d.item.name) !== 'reply') {
    const now = performance.now()
    signal(d.item, now)
    signal(prompts.find(p => p.id === d.item.prompt), now)
  }
  // a new call in the prompt you are looking at grows into its chain
  if (!old && level === 3 && d.item.prompt === focusP.id) { stopReplay(); buildChain(false) }
  panels()
}
function onPrompt(d) {
  if (!focusS || d.appId !== focusS.id || !d.item) return
  wake()
  const old = prompts.find(p => p.id === d.item.id)
  if (old) Object.assign(old, d.item)
  else {
    // it grows at the centre and every prompt before it moves one place along
    const p = body({ type: 'prompt', ...d.item })
    if (d.item.id === 'earlier') prompts.unshift(p); else prompts.push(p)
    layoutPrompts()
    for (let a = 0; a < 3; a++) p.pos[a] = focusS.pos[a]
    shove(prompts, p, P_STEP * 2.5, 1.2)
  }
  recount(d.item.id)
  if (level === 3 && focusP.id === d.item.id) buildChain(false)
  panels()
}
function connect() {
  const es = new EventSource(`/events?token=${TOKEN}`)
  es.addEventListener('open', () => { if (level >= 2) api('/watch', { appId: focusS.id }) })
  es.addEventListener('state', m => { $('link').textContent = DEMO ? 'DEMO' : 'LIVE'; $('link').style.color = 'var(--run)'; onState(JSON.parse(m.data)) })
  es.addEventListener('activity', m => onActivity(JSON.parse(m.data)))
  es.addEventListener('tasks', m => onTasks(JSON.parse(m.data)))
  es.addEventListener('task', m => onTask(JSON.parse(m.data)))
  es.addEventListener('prompt', m => onPrompt(JSON.parse(m.data)))
  es.addEventListener('busy', m => { const d = JSON.parse(m.data); if (focusS && d.appId === focusS.id) busy = !!d.busy })
  es.onerror = () => {
    $('link').textContent = 'RETRYING'; $('link').style.color = 'var(--wait)'
    // a restarted server has a new token: pick it up with a fresh page
    if (es.readyState === EventSource.CLOSED) { es.close(); const retry = () => fetch('/health').then(r => r.ok ? location.reload() : setTimeout(retry, 3000)).catch(() => setTimeout(retry, 3000)); setTimeout(retry, 2000) }
  }
}
function tickClock() {
  $('clock').textContent = hms(Date.now())
  for (const s of document.querySelectorAll('[data-since]')) s.textContent = `${took({ startedAt: +s.dataset.since })}…`
}
tickClock()
setInterval(tickClock, 1000)
if (DEMO) document.title = 'Observatory (demo)'
resize(); build([]); chrome(); connect(); requestAnimationFrame(frame)
window.__map = { go, jumpTo, mark, state: () => ({ level, focus, hover, clusters, sessions, prompts, chain, cam, focusS, focusP, thought }) } // for trying things from the console

