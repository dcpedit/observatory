// The Session Map as a universe: what is where, what it means, the labels, the console, the live data.
// What it all looks like is scene.js.
import * as scene from './scene.js'
import { hash, rng, gauss, lerp, sub, len, norm, cross, dot, hsl, swell, tilt, planetOf } from './util.js'
const { token: TOKEN, demo: DEMO } = window.MAP
const $ = id => document.getElementById(id)

const css = c => `${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)}`
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]

// ───────────────────────── what the colours say
const STATUS_CSS = { running: '#4df0c0', waiting: '#ffc457', done: '#8fa3d0', error: '#ff6b6b', stopped: '#56668f' }
const CAT_CSS = { read: '#5aa9ff', write: '#ff9d5c', shell: '#c58bff', agent: '#ff6fb5', web: '#ffe066', mcp: '#3dd6d0', other: '#a8b3cf', reply: '#f4f6ff' }
const STATUS = Object.fromEntries(Object.entries(STATUS_CSS).map(([k, v]) => [k, hex(v)]))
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
// 3: in orbit over one planet: the expedition a prompt set off, a ship for each call.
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
  const r = turn ? turn(b.rel) : b.rel // a star lies in the plane of its galaxy; an outpost turns with its planet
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
// a spiral with even steps along it: step k is `s` from step k-1, turns are 2πb apart. k = 0 is the centre.
function spiral(k, s, b, turn = 0) { const th = Math.sqrt(2 * s * k / b), r = b * th; return [Math.cos(th + turn) * r, Math.sin(th + turn) * r, th, r] }

// ───────────────────────── layer 0 and 1: projects and their sessions
// Where a project sits says how lately it was used: one with a session at work is at the
// centre, and the longer a project has been idle the further out it lies. The direction
// is the project's own, by name, so it drifts in and out along one line and is found again.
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
    return { type: 'cluster', project: p, radius, active, hot: active || now - p.lastAt < HOT_MS, home: [Math.cos(theta) * s * dist, y * dist * .75, Math.sin(theta) * s * dist], seed: hash(p.path), turn: theta, tiltX: (r() - .5) * .9, tiltZ: (r() - .5) * .9, tint: hsl(hue, .75, .6), pale: hsl(hue, .5, .74), sessions: shown, nodes: [] }
  })
  for (let it = 0; it < 60; it++)
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const d = sub(cs[j].home, cs[i].home), l = len(d) || .01, want = (cs[i].radius + cs[j].radius) * 1.15
      if (l < want) { const k = (want - l) / l * .5; for (let a = 0; a < 3; a++) { cs[i].home[a] -= d[a] * k; cs[j].home[a] += d[a] * k } }
    }
  // one already on screen starts from where it is and drifts to its new place; a new one grows where it belongs
  cs.forEach((c, i) => { const old = was.get(c.project.path); c.center = (old?.center ?? c.home).slice(); c.h = old?.h || 0; c.hc = old?.hc; c.grow = old ? old.grow : 0; c.wait = old ? 0 : was.size ? 0 : i * .03 })
  return cs
}

const HUB = 6 // steps of the spiral left empty at the middle, so the newest sessions stand clear of the galaxy's core
function build(projects) {
  const before = byId, first = !before.size
  clusters = layout(projects); sessions = []; byId = new Map()
  for (const c of clusters) {
    // Sessions wind out from the middle of their project, newest first: anything at work, then the
    // most recent, then older and older along the spiral, each smaller and fainter than the last.
    const order = c.sessions.slice().sort((a, b) => (b.status !== 'done') - (a.status !== 'done') || (a.status !== 'done' ? (a.appId < b.appId ? -1 : 1) : b.ranAt - a.ranAt)) // those at work keep a fixed order among themselves: two busy sessions do not trade places with every update
    const R = c.radius, n = order.length, step = Math.min(9, .62 * R / Math.sqrt(.91 * (n + HUB)))
    c.spread = spiral(Math.max(1, n - 1) + HUB, step, step / 2.2)[3] + step // how far out the oldest session lies
    c.gR = Math.max(11, c.spread * 1.25) // the galaxy's dust reaches a little past its outermost star
    const fresh = []
    order.forEach((s, k) => {
      const old = before.get(s.appId)
      const node = old && old.rel ? old : body({ type: 'session', id: s.appId, phase: (hash(s.appId) % 628) / 100 })
      const [x, z, th, rad] = spiral(k + HUB, step, step / 2.2, c.turn)
      node.session = s; node.cluster = c; node.rank = k; node.age = n > 1 ? k / (n - 1) : 0
      node.home = [x, Math.sin(th * 1.3) * step * .12, z]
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
  prompts.forEach((p, i) => { p.k = n - 1 - i; p.ang ??= (hash(p.id) % 6283) / 1000; placePrompt(p, 0) })
}
function placePrompt(p, dt) {
  const r = orbitOf(p.k)
  p.ang += dt * .011 * Math.pow(P_FIRST / r, 1.5)
  p.home = [Math.cos(p.ang) * r, 0, Math.sin(p.ang) * r]
}
function recount() {
  for (const p of prompts) { p.calls = 0; p.agents = 0; p.failed = 0; p.running = 0 }
  const by = new Map(prompts.map(p => [p.id, p]))
  for (const t of tasks.values()) {
    const p = by.get(t.prompt); if (!p) continue
    if (t.kind === 'agent') p.agents++; else if (t.name !== 'Reply' && t.name !== 'Note') p.calls++
    if (t.status === 'error') p.failed++
    if (taskStatus(t) === 'running') p.running++
  }
}
const promptLive = p => p.running > 0 || (p.k === 0 && focusS && focusS.session.status === 'running')

// ───────────────────────── layer 3: what one prompt set off, built on its planet and in orbit round it
// The main session's calls are outposts on the surface, one after another along a route that winds
// round the globe: the first where the route starts, each later one a step further on, the newest at
// the end of the line. Nothing on the ground ever moves. Instead the globe turns a step with each new
// outpost, so the newest is always the one facing you, and you drag to turn it yourself.
// An agent is a launch pad on that route. Its own calls are satellites: the first directly overhead,
// the rest strung out ahead of it along an orbit tilted against the route. An agent that one of those
// starts is a larger satellite in the string, with a higher string of its own.
// Everything is placed from the planet's centre, in the planet's own frame, and turned with it.
const S_STEP = .12 // from one outpost to the next, along the ground
const PLANET_R = scene.PLANET_R, GROUND = PLANET_R * 1.012, SAT_R = PLANET_R * 1.28, ORBIT_DIST = 1.55
const LAT0 = .4, LAP_DROP = .24, LAT_MIN = -1.15 // the route starts in the north and drops a band lower with every lap
const onSphere = (r, th, lat) => [r * Math.cos(lat) * Math.cos(th), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(th)]
const rotY = (a, v) => { const c = Math.cos(a), sn = Math.sin(a); return [v[0] * c - v[2] * sn, v[1], v[0] * sn + v[2] * c] }
// the stops along the route, first to last: [place, the way the route runs there, how far round the globe]
function route(n) {
  const out = []
  let th = 0, lat = LAT0
  for (let i = 0; i < n; i++) {
    out.push([onSphere(GROUND, th, lat), [-Math.sin(th), 0, Math.cos(th)], th])
    const d = S_STEP / (GROUND * Math.cos(lat))
    th += d
    if (lat > LAT_MIN) lat -= LAP_DROP * d / 6.2831853
  }
  return out
}
function buildChain(entering) {
  if (!focusP) { chain = []; return }
  chain = [...tasks.values()].filter(t => t.prompt === focusP.id).sort((a, b) => a.startedAt - b.startedAt)
  const here = new Set(chain.map(t => t.id)), kids = new Map(), main = []
  for (const t of chain) {
    t.type = 'task'; t.cat ??= catOf(t.name); t.phase ??= (hash(t.id) % 628) / 100
    const up = here.has(t.parent) ? tasks.get(t.parent) : null
    t.up = up; t.depth = up ? (up.depth ?? 0) + 1 : 0
    if (up) { if (!kids.has(up.id)) kids.set(up.id, []); kids.get(up.id).push(t) } else main.push(t)
  }
  const fresh = []
  const ensure = (t, from, i) => { if (!t.rel) { body(t, from); if (entering) t.wait = Math.min(.9, i * .012); else fresh.push(t) } }
  const N = main.length, stops = route(N + 1)
  main.forEach((t, i) => {
    t.k = N - 1 - i; t.prev = main[i - 1] || null
    t.model = t.cat === 'reply' ? 'beacon' : 'post'
    const home = t.cat === 'reply' ? stops[i][0].map(v => v * 1.055) : stops[i][0] // what Claude said hangs just over the ground
    const site = !entering && !t.rel && thought.live && thought.live.amt > .25 ? thought.live : null
    ensure(t, home, t.k) // an outpost rises where it stands
    t.home = home; t.fly = stops[i][1] // after ensure: a new body starts with no home of its own
    if (site) { site.feed = { to: t, at: performance.now() }; thought.live = null; t.rate = 1.15 } // the survey is spent on this outpost; the next thought marks out a new site
  })
  focusP.next = stops[N] // where the next outpost will go
  focusP.yawTo = (focusP.face ?? 0) + .3 - (N ? stops[N - 1][2] : 0)
  // the satellites: each string on a great circle through the thing that launched it, turned to one
  // side of the way that is heading (sides alternate, so neighbouring strings part)
  let side = 0
  for (const t of chain) {
    const list = kids.get(t.id); if (!list) continue
    const u = norm(t.home), r = t.up ? len(t.home) + PLANET_R * .2 : SAT_R, lean = (side++ % 2 ? -1 : 1) * (.62 + ((hash(t.id) % 100) / 100 - .5) * .3)
    const f = norm(sub(t.fly, u.map(v => v * dot(t.fly, u)))), w = cross(u, f) // forward along the surface, and to its side
    const d = [f[0] * Math.cos(lean) + w[0] * Math.sin(lean), f[1] * Math.cos(lean) + w[1] * Math.sin(lean), f[2] * Math.cos(lean) + w[2] * Math.sin(lean)]
    list.forEach((c, j) => {
      c.k = list.length - 1 - j; c.prev = j ? list[j - 1] : t; c.model = 'sat'
      const a = j * S_STEP * .75 / r, ca = Math.cos(a), sa = Math.sin(a)
      ensure(c, j ? list[j - 1].rel : t.rel, j) // the first is launched from its pad, each later one from the satellite before it
      c.home = [(u[0] * ca + d[0] * sa) * r, (u[1] * ca + d[1] * sa) * r, (u[2] * ca + d[2] * sa) * r]
      c.fly = [d[0] * ca - u[0] * sa, d[1] * ca - u[1] * sa, d[2] * ca - u[2] * sa]
    })
  }
  for (const t of fresh) { const r = rotY(focusP.yaw ?? focusP.yawTo, t.rel); for (let a = 0; a < 3; a++) t.pos[a] = focusP.pos[a] + r[a] }
}
const taskStatus = t => (t.status === 'running' && focusS && focusS.session.status === 'done' && Date.now() - t.startedAt > 120000 ? 'stopped' : t.status)
const agentOf = t => { const p = tasks.get(t.parent); return p && p.kind === 'agent' ? p : null }

// ───────────────────────── moving between layers
const cam = { target: [0, 0, 0], yaw: .6, pitch: .22, dist: 520, off: [0, 0, 0], tYaw: .6, tPitch: .22, tDist: 520 }
// The opening view frames what is in use: projects with work under way or touched in the last day
// (the nearest handful when that is too few). Older ones lie further out: zoom out to reach them.
function overviewDist() {
  const near = clusters.slice().sort((a, b) => len(a.home) - len(b.home))
  const hot = near.filter(c => c.hot), frame = hot.length >= 5 ? hot : near.slice(0, Math.max(hot.length, Math.min(6, near.length)))
  return Math.max(150, Math.max(0, ...frame.map(c => len(c.home) + c.radius)) * 2.25)
}
const projectDist = c => c.spread * 2.7 + 10 // close enough that the whole spiral of sessions fills the view
const SESSION_DIST = 3.9 // the star and its nearest half dozen orbits
// what the camera is held to: it follows this as it moves, plus where zooming has leaned it
const anchor = () => (level === 0 ? [0, 0, 0] : level === 1 ? focusC.center : level === 2 ? focusS.pos : focusP.pos)

function api(path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-map-token': TOKEN }, body: JSON.stringify(body) }).catch(() => undefined) }
function watch(id) {
  tasks = new Map(); prompts = []; chain = []; focusP = null; selected = null; busy = false
  watchState = id ? 'loading' : 'idle'
  api('/watch', { appId: id }).then(r => { if (id && focusS && focusS.id === id && (!r || !r.ok)) { watchState = 'missing'; chrome() } })
}
function go(lv, ref) {
  const was = focusS && focusS.id
  if (lv !== 2 || ref.id !== jump) jump = null // any other move calls off a jump that is under way
  // the universe is seen from the side; a galaxy and a solar system lie flat, so they are looked down
  // on; over a planet the view is lower, with the fleet above the curve of the world
  if (lv !== level) cam.tPitch = [.22, .95, .72, .34][lv]
  level = lv; hover = null; focus = null; selected = null; cam.off = [0, 0, 0]
  if (lv === 0) { focusC = focusS = focusP = null; cam.tDist = overviewDist() }
  else if (lv === 1) { focusC = ref; focusS = focusP = null; cam.tDist = projectDist(ref) }
  else if (lv === 2) { focusS = ref; focusC = ref.cluster; focusP = null; chain = []; cam.tDist = SESSION_DIST }
  else {
    // the globe is turned so that the newest outpost faces you, the route trailing back across its face
    focusP = ref; ref.face = Math.PI / 2 - cam.tYaw
    for (const t of tasks.values()) if (t.prompt === ref.id) t.rel = null
    buildChain(true); ref.yaw = ref.yawTo; cam.tDist = ORBIT_DIST
  }
  const now = focusS && focusS.id
  if (now !== was) watch(now || null)
  chrome()
}
// Straight to where a session is working, from anywhere on the map: into the session, and on into
// its newest prompt as soon as its prompts are known. The view flies there in one move.
let jump = null
function jumpTo(n) {
  if (focusS === n && prompts.length) { jump = null; return go(3, prompts[prompts.length - 1]) }
  jump = n.id
  go(2, n)
}
const up = () => (level === 3 ? go(2, focusS) : level === 2 ? go(1, focusC) : level === 1 ? go(0) : undefined)

// ───────────────────────── input
let drag = null, moved = 0, mouse = null
stage.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = 0; stage.setPointerCapture(e.pointerId); stage.classList.add('drag') })
stage.addEventListener('pointermove', e => {
  mouse = [e.offsetX, e.offsetY]
  if (!drag) return
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy); drag = { x: e.clientX, y: e.clientY }
  cam.tYaw -= dx * .006; cam.tPitch = Math.max(-1.2, Math.min(1.2, cam.tPitch + dy * .005))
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
  mark(pick(e.offsetX, e.offsetY))
})
stage.addEventListener('dblclick', e => { const hit = pick(e.offsetX, e.offsetY); if (hit) enter(hit) })
// Zooming is how you change layer: far enough in and the next one opens, far enough out and it closes.
// Zooming in leans the view toward what is under the pointer, so that is what opens.
// One scroll gesture opens (or closes) one layer. A trackpad keeps sending scroll long after the
// fingers lift; once a gesture has changed layer, the rest of it is dropped, or it would carry the
// view straight on through the layer it has just framed. That tail only ever dies away, in the same
// direction. So a pause ends it, and so does anything a tail cannot do: scrolling the other way, or
// scrolling harder than the event before. Failing all of those it is over within the second, so a
// hand that simply keeps scrolling is never left waiting.
// What a click has marked is what zooming in heads for; with nothing marked, it is what the pointer is nearest.
let wheelAt = 0, wheelSpent = 0, wheelDir = 0, wheelWas = 0
const MAC = /Mac|iPhone|iPad/.test(navigator.platform)
stage.addEventListener('wheel', e => {
  e.preventDefault()
  // On a Mac the page follows your fingers, so pushing them away from you (a positive delta) is what
  // goes in. A pinch arrives as a wheel with ctrl held, and already has the right sign.
  const dy = MAC && !e.ctrlKey ? -e.deltaY : e.deltaY
  const t = performance.now(), gap = t - wheelAt, was = level, size = Math.abs(dy), inward = dy < 0
  wheelAt = t
  if (wheelSpent) {
    const tail = gap < 180 && inward === wheelDir && size <= wheelWas * 1.25 + 1 && t - wheelSpent < 900
    wheelWas = size
    if (tail) return
    wheelSpent = 0
  }
  // the last layer has nothing beneath it: zooming in stops while its calls still fill the view
  // Nor does any layer let the view run far past the point where the next one opens or this one closes:
  // with nothing there to open, the way back would be a long scroll that looks like nothing happening.
  const floor = level === 3 ? PLANET_R * 1.9 : level === 2 ? 1.7 : level === 1 ? projectDist(focusC) * .35 : 30
  const roof = level === 0 ? overviewDist() * 1.6 : level === 1 ? focusC.radius * 4.6 + 90 : level === 2 ? 20 : ORBIT_DIST * 2
  cam.tDist = Math.max(floor, Math.min(roof, cam.tDist * Math.exp(dy * .0015)))
  // where the pointer is plays no part: the view goes in on what is marked, or else on the middle of the
  // screen, and what opens is whatever lies nearest the middle
  const at = [W / 2, H / 2], base = anchor()
  const lean = to => { for (let i = 0; i < 3; i++) cam.off[i] = lerp(cam.off[i], to[i] - base[i], .22) }
  if (!inward) for (let i = 0; i < 3; i++) cam.off[i] *= .8
  if (level === 0) {
    const c = aim('cluster') || nearest(clusters.filter(c => c.scr), at)
    if (inward && c) { lean(c.center); if (cam.tDist < c.radius * 4 + 40) go(1, c) }
  } else if (level === 1) {
    const n = aim('session') || nearest(focusC.nodes.filter(n => n.scr), at)
    if (inward && n) { lean(n.pos); if (cam.tDist < projectDist(focusC) * .45) go(2, n) }
    else if (!inward && cam.tDist > focusC.radius * 4.6 + 60) go(0)
  } else if (level === 2) {
    const p = aim('prompt') || nearest(prompts.filter(p => p.scr), at)
    if (inward && p) { lean(p.pos); if (cam.tDist < 2.2) go(3, p) }
    else if (!inward && cam.tDist > 16) go(1, focusC)
  } else if (!inward && cam.tDist > ORBIT_DIST * 1.7) go(2, focusS)
  if (level !== was) { wheelSpent = t; wheelDir = inward; wheelWas = size }
}, { passive: false })
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (focus || selected) mark(null); else up() }
  else if (e.key === 'Enter') { const n = focus && focus.type === 'session' ? focus : focusS; if (n) openSession(n) }
})
const aim = type => (focus && focus.type === type ? focus : null)
const nearest = (list, at) => { let best = null, bd = 1e9; for (const o of list) { const d = Math.hypot(o.scr[0] - at[0], o.scr[1] - at[1]); if (d < bd) { bd = d; best = o } } return best }

let labelRects = [] // { x, y, w, h, hit } from the last frame
function pick(x, y) {
  for (let i = labelRects.length - 1; i >= 0; i--) { const r = labelRects[i]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.hit } // the label on top wins
  const near = (list, reach) => { let best = null, bd = 1e9; for (const n of list) { if (!n.scr) continue; const d = Math.hypot(n.scr[0] - x, n.scr[1] - y); if (d < Math.max(reach, (n.px || 0) + 4) && d < bd) { bd = d; best = n } } return best }
  if (level === 3) { const t = near(chain, 12); if (t) return t }
  if (level >= 2) { const p = near(prompts.filter(p => p !== focusP), 12); if (p) return p }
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
// newest session in its galaxy) down to a dull orange ember (the oldest).
const HOT = [1, .97, .9], EMBER = [1, .56, .3]
const starColor = n => (n.session.status !== 'done' ? lerp3([1, 1, 1], STATUS[n.session.status], .62) : lerp3(HOT, EMBER, Math.pow(n.age, .7)))

function frame(now) {
  requestAnimationFrame(frame)
  // with nothing going on, every other frame is enough
  if (now - awake > 2500 && (skip = !skip)) return
  const raw = (now - last) / 1000, dt = Math.max(0, Math.min(.05, raw)); last = now; frameDt = dt // never backwards, whatever the clock does
  if (!W || !H) return
  // a machine that cannot keep up draws fewer pixels instead of fewer frames
  slowFrames = raw > .034 && raw < .5 ? slowFrames + 1 : Math.max(0, slowFrames - 2)
  if (slowFrames > 90 && quality > 1) { quality = Math.max(1, quality - .5); slowFrames = 0; resize() }
  if (!drag && level === 0) cam.tYaw += dt * .02 // only the overview drifts: inside a project the labels hold still
  const time = now / 1000, ease = 1 - Math.exp(-dt * 7)
  deep = lerp(deep, level === 3 ? 1 : 0, 1 - Math.exp(-dt * 2.4))
  if (focusS !== sunOf) { sunOf = focusS; sunAmt = 0 }
  sunAmt = lerp(sunAmt, level >= 2 ? 1 : 0, 1 - Math.exp(-dt * 3))

  // everything finds its place: galaxies drift, then each layer's bodies are stepped on their springs
  drift(dt)
  for (const c of clusters) { c.lay ||= v => tilt(c, v); for (const n of c.nodes) stepBody(n, dt, c.center, c.lay) }
  if (level >= 2) for (const p of prompts) { placePrompt(p, dt); stepBody(p, dt, focusS.pos) }
  if (level === 3) {
    // the globe turns to keep the newest outpost facing you; everything on and round it turns with it
    focusP.yaw = lerp(focusP.yaw ?? focusP.yawTo, focusP.yawTo, 1 - Math.exp(-dt * 2))
    const spin = v => rotY(focusP.yaw, v)
    for (const t of chain) { stepBody(t, dt, focusP.pos, spin); t.dir = spin(t.fly) }
  }

  // the camera stays with what is in focus, wherever that has moved to; distance eases by ratio, so
  // a dive from the whole map down to one prompt takes the same time as a small step
  const k = 1 - Math.exp(-dt * 2.6), base = anchor()
  cam.yaw = lerp(cam.yaw, cam.tYaw, 1 - Math.exp(-dt * 5)); cam.pitch = lerp(cam.pitch, cam.tPitch, 1 - Math.exp(-dt * 5))
  const wasDist = cam.dist
  cam.dist = Math.exp(lerp(Math.log(cam.dist), Math.log(cam.tDist), k))
  // The pan closes at least as fast as the zoom does. Otherwise a deep zoom magnifies whatever distance
  // is still left to travel, and the thing being zoomed into swings off the screen before it comes back.
  const pace = (1 - k) * Math.min(1, cam.dist / wasDist)
  // What the view is held to can itself be carried somewhere: a session moves when its project's
  // sessions are reordered, a planet creeps along its orbit. The view is carried with it, exactly, so
  // what you are looking at stays put on screen while the layers above rearrange themselves.
  const held = level === 0 ? null : level === 1 ? focusC.project.path : level === 2 ? focusS : focusP
  if (held && held === cam.held) for (let i = 0; i < 3; i++) cam.target[i] += base[i] - cam.heldAt[i]
  cam.held = held; cam.heldAt = base.slice()
  for (let i = 0; i < 3; i++) { const goal = base[i] + cam.off[i]; cam.target[i] = goal + (cam.target[i] - goal) * pace }
  const eye = [cam.target[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.target[1] + cam.dist * Math.sin(cam.pitch), cam.target[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)]
  VP = scene.look(eye, cam.target, Math.max(.005, cam.dist * .02), 6000)
  const pxScale = H * scene.ratio / (2 * Math.tan(FOV / 2)), cssPx = pxScale / scene.ratio // device and css pixels per world unit, one unit away
  const world = px => px * 2.5 * cam.dist / cssPx // a sprite this many css px across at the focus depth

  for (const c of clusters) { c.scr = project(c.center); c.scrR = c.scr ? Math.max(18, c.gR * .8 * cssPx / c.scr[2]) : 0 }

  const nodeData = scene.spriteBuf(sessions.length + prompts.length + chain.length * 2 + THOUGHTS * 4 + 8), lineData = scene.lineBuf(chain.length * 4 + 8)
  let o = 0, lo = 0
  const put = (p, c, a, size, phase, kind = 1) => { nodeData[o++] = p[0]; nodeData[o++] = p[1]; nodeData[o++] = p[2]; nodeData[o++] = c[0]; nodeData[o++] = c[1]; nodeData[o++] = c[2]; nodeData[o++] = a; nodeData[o++] = size; nodeData[o++] = phase; nodeData[o++] = kind }
  // a link is drawn out from the older end as the newer one grows in
  const link = (from, to, g, c, a) => {
    const t = Math.min(1, g)
    lineData[lo++] = from[0]; lineData[lo++] = from[1]; lineData[lo++] = from[2]; lineData[lo++] = c[0]; lineData[lo++] = c[1]; lineData[lo++] = c[2]; lineData[lo++] = a
    lineData[lo++] = lerp(from[0], to[0], t); lineData[lo++] = lerp(from[1], to[1], t); lineData[lo++] = lerp(from[2], to[2], t); lineData[lo++] = c[0]; lineData[lo++] = c[1]; lineData[lo++] = c[2]; lineData[lo++] = a
  }

  // stars: the newer the session, the bigger and brighter; the one you are inside has become the sun
  for (const n of sessions) {
    const s = n.session, live = s.status !== 'done', mine = n.cluster === focusC, fade = Math.pow(n.age, .6)
    let px, a
    if (level === 0) { px = 0; a = 0 } // from out here a galaxy is only itself; its stars come out when you go into it
    else if (!mine) { px = 0; a = 0 } // only the galaxy you are in shows its stars
    else if (level === 1) { px = live ? 13 : lerp(11, 5, fade); a = live ? 1 : lerp(1, .42, fade) }
    else { px = n === focusS ? 0 : 3.6; a = n === focusS ? 0 : level === 2 ? .4 : .2 }
    n.px = lerp(n.px, px, ease); n.alpha = lerp(n.alpha, a, ease)
    // only a session that is working breathes; one waiting on you or idle holds still
    const beat = s.status === 'running' ? (.5 + .5 * Math.sin(time * 4 + n.phase)) * .25 : 0
    // a star that is not showing (hidden on this layer, or not yet grown) is not drawn at all
    const size = world(n.px * swell(n.grow) * (1 + beat)), shown = n.alpha * Math.min(1, n.grow * 2)
    if (size > 1e-6 && shown > .004) put(n.pos, starColor(n), shown, size, n.phase || 0)
    n.scr = n.grow > .02 ? project(n.pos) : null
  }
  // planets: scene.js draws the worlds; here, how big each is, how plainly it shows, where it is on screen
  if (level >= 2) for (const p of prompts) {
    const k = planetOf(p), live = promptLive(p)
    p.rad = lerp(p.rad ?? k.radius, k.radius, ease)
    p.alpha = lerp(p.alpha, level === 3 ? (p === focusP ? 1 : 0) : .5 + .5 * Math.exp(-p.k / 10), ease)
    p.scr = p.grow > .02 ? project(p.pos) : null
    p.px = p.scr ? Math.max(3.5, p.rad * swell(p.grow) * cssPx / p.scr[2]) : 0
    // a world whose prompt is being worked on glows, and the glow breathes
    if (live && level === 2) put(p.pos, STATUS.running, .55 * Math.min(1, p.grow * 2), p.rad * swell(p.grow) * (6.5 + Math.sin(time * 4) * .9), 0, 3)
  }
  // is this point hidden by the planet you are in orbit round?
  const behind = p => {
    const C = focusP.pos, dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2], L = Math.hypot(dx, dy, dz) || 1
    const ox = C[0] - eye[0], oy = C[1] - eye[1], oz = C[2] - eye[2], along = (ox * dx + oy * dy + oz * dz) / L
    return along > 0 && along < L && ox * ox + oy * oy + oz * oz - along * along < (PLANET_R * deep * .98) ** 2
  }
  // outposts and satellites: a model for each call (scene.js), a light in the colour of its kind, a beacon lit while it runs
  if (level === 3) for (const t of chain) {
    const st = taskStatus(t), run = st === 'running'
    const c = st === 'error' ? STATUS.error : st === 'stopped' ? STATUS.stopped : CAT[t.cat]
    // the newest outpost is the largest and the route tapers back from it; a launch pad (an agent) is larger than its satellites
    let L = t.up ? (t.kind === 'agent' ? .82 : .56) : Math.max(t.kind === 'agent' ? 1 : 0, .7 + .22 * Math.exp(-t.k / 12)) + (t.k === 0 ? .08 : 0)
    t.len = lerp(t.len ?? S_STEP * .6 * L, S_STEP * .6 * L, ease); t.col = c
    const beat = run ? .5 + .5 * Math.sin(time * 5 + t.phase) : 0, g = Math.min(1, t.grow * 2) * deep
    t.lit = run ? .5 + beat : 0
    t.scr = t.grow > .02 && !behind(t.pos) ? project(t.pos) : null // what is behind the planet has no label and cannot be clicked
    t.px = t.scr ? Math.max(4, t.len * .5 * swell(t.grow) * cssPx / t.scr[2]) : 0
    const far = t.up ? .7 : .5 + .5 * Math.exp(-t.k / 40) // a squadron is quieter than the main fleet
    put(t.pos, c, (run ? .42 : st === 'stopped' ? .08 : .2) * far * g, t.len * (run ? 2.3 + beat * .5 : 2.1), t.phase, 3)
    if (run) { const out = norm(sub(t.pos, focusP.pos)), h = t.len * (t.model === 'post' ? .5 : .3); put([t.pos[0] + out[0] * h, t.pos[1] + out[1] * h, t.pos[2] + out[2] * h], [.7, .9, 1], .5 * g, t.len * (.34 + beat * .16), t.phase, 4) }
    // the route is a pale line from outpost to outpost; a string of satellites is joined by a finer one, in its own colour, down to its pad
    if (t.prev) link(t.prev.pos, t.pos, t.grow, t.up ? c : [.86, .9, 1], (t.up ? (run ? .8 : .42) : .5 * far) * Math.min(1, t.prev.grow) * deep)
  }

  // Thinking: the turn is under way and no call is running, so Claude is working out what to do next.
  // The site of the next outpost is being surveyed: rings of light turn on the ground where it will
  // stand, and sparks climb a beam over it. When the call arrives its outpost rises there and the
  // light is drawn into it, until the survey is gone. The next stretch of thinking marks a new site.
  const thinks = thinking()
  if (thinks !== thought.was) { thought.was = thinks; panels() }
  thought.scr = null
  if (level !== 3) { thought.clouds.length = 0; thought.live = null }
  else {
    if (thinks && !thought.live) { const [at, fly] = focusP.next, up = norm(at); thought.clouds.push(thought.live = { rel: at, e1: fly, e2: cross(up, fly), up, amt: 0, seed: (now % 1000) / 10, feed: null }) }
    const live = thought.live
    if (live) {
      live.amt = lerp(live.amt, thinks ? 1 : 0, 1 - Math.exp(-dt * (thinks ? 1.6 : 4)))
      if (!thinks && live.amt < .02) { thought.clouds.splice(thought.clouds.indexOf(live), 1); thought.live = null } // the turn ended with nothing more to do: it fades
      else if (live.amt > .3) { const r = rotY(focusP.yaw, live.rel), at = [focusP.pos[0] + r[0], focusP.pos[1] + r[1], focusP.pos[2] + r[2]]; thought.scr = behind(at) ? null : project(at) }
    }
    for (let ci = thought.clouds.length - 1; ci >= 0; ci--) {
      const c = thought.clouds[ci], open = S_STEP * .7 * (.2 + .8 * c.amt), since = c.feed ? (now - c.feed.at) / 1000 : 0
      if (c.feed && since > FEED_S + .1) { thought.clouds.splice(ci, 1); continue }
      for (let i = 0; i < THOUGHTS; i++) {
        // two rings on the ground, turning against each other, and a column of sparks climbing between them
        const ring = i % 3, a = Math.floor(i / 3) * 6.2831853 / (THOUGHTS / 3) + c.seed + time * [.7, -1.4, 0][ring]
        const rad = [1, .6, .1][ring] * open * (1 + (ring ? 0 : .06 * Math.sin(time * 2.2))), rise = ring === 2 ? ((time * .45 + i * .137) % 1) * open * 2.4 : open * .06
        const cr = Math.cos(a) * rad, sr = Math.sin(a) * rad
        const q = rotY(focusP.yaw, [c.rel[0] + c.e1[0] * cr + c.e2[0] * sr + c.up[0] * rise, c.rel[1] + c.e1[1] * cr + c.e2[1] * sr + c.up[1] * rise, c.rel[2] + c.e1[2] * cr + c.e2[2] * sr + c.up[2] * rise])
        let p = [focusP.pos[0] + q[0], focusP.pos[1] + q[1], focusP.pos[2] + q[2]]
        let alpha = [.5, .42, .7][ring] * c.amt * (ring === 2 ? 1 - rise / (open * 2.4) : 1), size = [6, 5, 7][ring]
        if (c.feed) {
          // each light leaves in turn, slowly at first and then fast, curling round as it falls in
          const u = Math.max(0, Math.min(1, (since - (i / THOUGHTS) * FEED_S * .55) / (FEED_S * .45))), e = u * u * (3 - 2 * u) * u
          const to = c.feed.to.pos, dx = p[0] - to[0], dy = p[1] - to[1], dz = p[2] - to[2], turn = e * 2.4, cs = Math.cos(turn), sn = Math.sin(turn)
          p = [to[0] + (dx * cs - dz * sn) * (1 - e), to[1] + dy * (1 - e), to[2] + (dx * sn + dz * cs) * (1 - e)]
          size *= 1 - e * .75; alpha *= 1 - e * e * e; alpha *= 1 + e * 1.2 * (1 - e) // it brightens as it packs together, then is gone
        }
        put(p, [[.55, .8, 1], [.7, .6, 1], [.85, .95, 1]][ring], alpha, world(size), a, 2)
      }
    }
  }

  scene.render({
    time, dt, eye, dist: cam.dist, pxScale, level, deep, clusters, focusC, focusP, prompts, chain, hover, status: STATUS, nSprite: o / 10, nLine: lo / 7,
    sun: level >= 2 && focusS ? { pos: focusS.pos, color: starColor(focusS), amt: sunAmt, live: focusS.session.status === 'running' } : null,
  })

  if (mouse && !drag) { const h = pick(mouse[0], mouse[1]); if (h !== hover) { hover = h; stage.classList.toggle('hot', !!h) } }
  drawHud(now)
}
const THOUGHTS = 45, FEED_S = 1.1
const thought = { clouds: [], live: null, was: false, scr: null }
let busy = false, frameDt = .016
// Is Claude thinking in the prompt on screen? Its turn is under way, it is the newest prompt, and nothing
// it started is still running. A turn left hanging by a session that has since gone quiet does not count.
function thinking() {
  if (level !== 3 || !busy || !focusP || focusP.k !== 0 || chain.some(t => t.status === 'running')) return false
  if (focusS.session.status === 'running') return true
  let lastAt = focusP.at
  for (const t of chain) lastAt = Math.max(lastAt, t.endedAt || t.startedAt)
  return Date.now() - lastAt < 30000
}
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

// ───────────────────────── labels: only what belongs to the layer you are on
const F = (px, w = 600) => `${w} ${px}px ui-monospace, "SF Mono", Menlo, monospace`
let placed = [], sticky = new Set(), nextSticky = new Set(), named = new Set()
const keyOf = h => h.id || h.project.path
const stuck = h => (sticky.has(keyOf(h)) ? 0 : 1) // sorts labels already on screen first, so they do not trade places
const clipText = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t)
// parts: [{ text, color }]. Returns false when it would sit on another label.
function label(parts, x, y, o = {}) {
  const font = o.font || F(11), pad = o.pad ?? 6, h = o.h ?? 17
  ctx.font = font
  const widths = parts.map(p => ctx.measureText(p.text).width), w = Math.ceil(widths.reduce((a, b) => a + b, 0)) + pad * 2
  if (o.center) x -= w / 2
  if (o.left) x -= w
  x = Math.max(2, Math.min(W - w - 2, x))
  const r = { x, y: y - h / 2, w, h }
  if (!o.force && placed.some(q => r.x < q.x + q.w + 5 && r.x + r.w + 5 > q.x && r.y < q.y + q.h + 3 && r.y + r.h + 3 > q.y)) return false
  ctx.globalAlpha = o.alpha ?? 1
  ctx.fillStyle = o.bg || 'rgba(6,16,42,.72)'; ctx.fillRect(r.x, r.y, w, h)
  if (o.border) { ctx.strokeStyle = o.border; ctx.lineWidth = 1; ctx.strokeRect(r.x + .5, r.y + .5, w - 1, h - 1) }
  ctx.textBaseline = 'middle'
  let tx = r.x + pad
  parts.forEach((p, i) => { ctx.fillStyle = p.color || '#e6efff'; ctx.fillText(p.text, tx, y + .5); tx += widths[i] })
  ctx.globalAlpha = 1
  placed.push(r)
  if (o.hit) { labelRects.push({ ...r, hit: o.hit }); named.add(o.hit); if (!o.over) nextSticky.add(keyOf(o.hit)) }
  return true
}
// beside its dot: to the right, or to the left when that spot is taken. A label fades in with its dot.
const beside = (parts, n, o) => n.scr && n.grow > .5 && (label(parts, n.scr[0] + n.px + 6, n.scr[1], { alpha: Math.min(1, (n.grow - .5) * 2), ...o }) || label(parts, n.scr[0] - n.px - 6, n.scr[1], { alpha: Math.min(1, (n.grow - .5) * 2), ...o, left: true }))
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
const did = p => (p.calls || p.agents ? `${plural(p.calls || 0, 'call')}${p.agents ? ` · ${plural(p.agents, 'agent')}` : ''}` : promptLive(p) ? 'thinking' : 'answered')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// What the pointer is on, and what is marked, are always named. Those names are drawn last, over the
// rest, and take no part in the layout: pointing at one thing never moves or hides another's label.
const OVER = { force: true, over: true, bg: 'rgba(6,16,42,.94)' }
const lit = o => o === hover || o === focus
const wanted = type => [focus, hover].filter((o, i, a) => o && o.type === type && o.scr && !named.has(o) && a.indexOf(o) === i)
function projectLabel(c, alpha, over) {
  if (!c.scr || c.grow < .5 || c.scr[0] < -60 || c.scr[0] > W + 60 || c.scr[1] < -20 || c.scr[1] > H + 20) return
  const parts = [{ text: c.project.name }, { text: `  ${c.project.sessions.length}`, color: '#6b82b0' }]
  if (c.running) parts.push({ text: `  ● ${c.running}`, color: STATUS_CSS.running })
  if (c.waiting) parts.push({ text: `  ◆ ${c.waiting}`, color: STATUS_CSS.waiting })
  label(parts, c.scr[0], c.scr[1] + Math.min(80, c.scrR * .75) + 12, { center: true, alpha: (lit(c) ? 1 : alpha) * Math.min(1, (c.grow - .5) * 2), border: `rgba(${css(c.waiting ? STATUS.waiting : c.running ? STATUS.running : c.tint)},${lit(c) || c.running || c.waiting ? .9 : .45})`, hit: c, ...over })
}
// A ring that says something is so (running, failed, selected) eases in when that becomes true and
// eases out when it stops being true: it closes in to its place, and widens as it fades away.
function halo(n, key, on, color, base, w = 1, strength = .9) {
  const h = (n[key] = lerp(n[key] || 0, on ? 1 : 0, 1 - Math.exp(-frameDt * (on ? 6 : 3))))
  if (on) n[key + 'c'] = color
  if (h < .02 || !n.scr) return
  ringAt(n.scr, base + (1 - h) * (on ? 8 : 14), n[key + 'c'] || color, strength * h * Math.min(1, n.grow ?? 1), w)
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
  placed = []; labelRects = []; sticky = nextSticky; nextSticky = new Set(); named = new Set()

  // a ring where a session just made a call
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i], t = (now - r.at) / 1200
    if (t > 1) { rings.splice(i, 1); continue }
    if (r.node.scr) ringAt(r.node.scr, r.node.px + 4 + t * 34, r.color, Math.min(1, t * 7) * (1 - t) * .7)
  }

  reticles(now) // under the labels, so a name is never struck through by its own ring

  if (level === 0) {
    // a project with a session at work, or one waiting on you, wears a ring in that colour
    for (const c of clusters) {
      const on = c.running + c.waiting > 0
      if (on) c.hc = c.waiting ? STATUS.waiting : STATUS.running
      const h = (c.h = lerp(c.h || 0, on ? 1 : 0, 1 - Math.exp(-frameDt * (on ? 4 : 2.2))))
      if (!c.scr || h < .02) continue
      const g = Math.min(1, c.grow) * h
      const r = c.scrR * .95 * swell(c.grow) + (1 - h) * (on ? 10 : 18) + (c.running ? Math.sin(now / 420 + c.seed) * 1.5 : 0) // it breathes only while something runs
      ringAt(c.scr, r, c.hc, .75 * g, 1.5); ringAt(c.scr, r + 3, c.hc, .18 * g, 5)
    }
    const order = clusters.filter(c => c.scr).sort((a, b) => (b.running + b.waiting > 0) - (a.running + a.waiting > 0) || stuck(a) - stuck(b) || a.scr[2] - b.scr[2]) // the busy ones get their label first
    for (const c of order) projectLabel(c, Math.max(.35, Math.min(1, 1.4 - Math.abs(c.scr[2] - cam.dist) / cam.dist)))
    for (const c of wanted('cluster')) projectLabel(c, 1, OVER)
  } else if (level === 1) {
    // names go to the newest first, so those are the ones you can read
    const list = focusC.nodes.filter(n => n.scr).sort((a, b) => a.rank - b.rank)
    const name = (n, over) => {
      const s = n.session, live = s.status !== 'done'
      const parts = [{ text: clipText(s.title, 34), color: live || n.rank < 3 ? '#fff' : '#c3d2f2' }, { text: `  ${live ? (s.status === 'waiting' ? 'needs you' : 'running') : ago(Date.now() - s.ranAt)}`, color: STATUS_CSS[s.status] }]
      return beside(parts, n, { font: F(n.rank < 3 || live ? 10.5 : 9.5), h: 16, hit: n, border: live || lit(n) ? `rgba(${css(STATUS[s.status])},.6)` : undefined, ...over })
    }
    let shown = 0
    for (const n of list) {
      halo(n, 'h', n.session.status !== 'done', STATUS[n.session.status], n.px + 3.5, 1, .8)
      if (shown < 16 && name(n)) shown++
    }
    for (const n of wanted('session')) name(n, OVER)
  } else if (level === 2) {
    const list = prompts.filter(p => p.scr).sort((a, b) => a.k - b.k)
    const name = (p, over) => {
      const live = promptLive(p)
      const parts = [{ text: clipText(p.text, p.k === 0 ? 56 : 42), color: p.k < 3 ? '#fff' : '#c3d2f2' }, { text: `  ${did(p)}`, color: '#6b82b0' }]
      if (p.failed) parts.push({ text: `  ✗ ${p.failed}`, color: STATUS_CSS.error })
      if (live) parts.push({ text: '  running', color: STATUS_CSS.running })
      const o = { font: F(p.k === 0 ? 11 : p.k < 3 ? 10.5 : 9.5, p.k === 0 ? 700 : 600), h: p.k === 0 ? 18 : 16, hit: p, force: p.k === 0, border: live ? `rgba(${css(STATUS.running)},.7)` : lit(p) || p.k === 0 ? 'rgba(200,215,255,.55)' : undefined, ...over }
      // the newest is named above its dot, where a long prompt has room; the rest beside theirs
      return p.k === 0 ? p.grow > .5 && label(parts, p.scr[0], p.scr[1] - p.px - 16, { ...o, center: true }) : beside(parts, p, o)
    }
    let shown = 0
    for (const p of list) {
      halo(p, 'h', promptLive(p), STATUS.running, p.px + 3.5, 1, .85)
      if (shown < 12 && name(p)) shown++
    }
    for (const p of wanted('prompt')) name(p, OVER)
  } else {
    const head = chain.find(t => !t.up && t.k === 0), tail = chain.find(t => !t.up)
    // The main timeline: one bold, pale line from the first call to the latest, bead to bead. It is the
    // thing to follow; everything that branches off it is drawn finer.
    ctx.lineCap = 'round'
    for (const t of chain) {
      const a = !t.up && t.prev && t.prev.scr, b = t.scr
      if (!a || !b) continue
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), gap = t.prev.px + t.px + 3
      if (l <= gap) continue
      const ux = dx / l, uy = dy / l, g = Math.min(1, t.grow), end = t.prev.px + 1.5 + (l - gap) * g
      ctx.strokeStyle = `rgba(226,234,255,${(.38 + .5 * Math.exp(-t.k / 40)) * Math.min(1, t.prev.grow)})`
      ctx.lineWidth = 1.4 + 1.6 * Math.exp(-t.k / 30)
      ctx.beginPath(); ctx.moveTo(a[0] + ux * (t.prev.px + 1.5), a[1] + uy * (t.prev.px + 1.5)); ctx.lineTo(a[0] + ux * end, a[1] + uy * end); ctx.stroke()
    }
    const text = t => [...(t === head ? [{ text: 'LATEST  ', color: '#fff' }] : t === tail ? [{ text: 'FIRST  ', color: '#8fa3d0' }] : []), { text: toolName(t.name), color: CAT_CSS[t.cat] }, { text: t.label ? ' ' + clipText(t.label, t.kind === 'agent' ? 38 : 30) : '' }, ...(t.kind === 'agent' && t.agentType ? [{ text: `  ${t.agentType}`, color: '#6b82b0' }] : [])]
    const name = (t, force, over) => beside(text(t), t, { font: F(t.kind === 'agent' ? 10.5 : 9.5, t.kind === 'agent' ? 700 : 600), h: t.kind === 'agent' ? 16 : 14, pad: 4, hit: t, force, ...over, border: force || over || taskStatus(t) === 'running' ? `rgba(${css(taskStatus(t) === 'error' ? STATUS.error : CAT[t.cat])},.7)` : undefined })
    // the head wears a double ring, and both ends are always named
    const sel = tasks.get(selected)
    if (head) name(head, true)
    if (tail && tail !== head) name(tail, true)
    if (sel && sel.scr && sel !== head && sel !== tail) name(sel, true)
    for (const t of chain) {
      const st = taskStatus(t)
      halo(t, 'h', st === 'running', CAT[t.cat], t.px + 3.5)
      halo(t, 'he', st === 'error', STATUS.error, t.px + 2.5, 1, .8)
      // the head's double ring passes from the old head to the new one
      halo(t, 'hh', t === head, [1, 1, 1], t.px + 5, 1.5); halo(t, 'hi', t === head, [1, 1, 1], t.px + 9, 1, .3)
    }
    if (thought.scr && thought.live) { ctx.font = F(9.5); ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillStyle = `rgba(190,200,255,${.85 * Math.min(1, (thought.live.amt - .3) * 2)})`; ctx.fillText('thinking…', thought.scr[0], thought.scr[1] + 22); ctx.textAlign = 'left' }
    // names for what matters now: agents, anything running, then the newest
    const rest = chain.filter(t => t !== sel && t !== head && t !== tail)
    for (const t of rest) if (t.kind === 'agent') name(t)
    for (const t of rest) if (t.kind !== 'agent' && taskStatus(t) === 'running') name(t)
    const recent = rest.filter(t => t.kind !== 'agent' && taskStatus(t) !== 'running').slice(-14).reverse().sort((a, b) => stuck(a) - stuck(b))
    let n = 0
    for (const t of recent) { if (n >= 10) break; if (name(t)) n++ }
    for (const t of wanted('task')) name(t, false, OVER)
  }

  // key: what the colours on this layer mean
  const key = level === 3 ? [['read', CAT_CSS.read], ['write', CAT_CSS.write], ['shell', CAT_CSS.shell], ['agent', CAT_CSS.agent], ['web', CAT_CSS.web], ['mcp', CAT_CSS.mcp], ['other', CAT_CSS.other], ['said', CAT_CSS.reply], ['failed', STATUS_CSS.error], ['○ running', ''], ['· an outpost per call · satellites are an agent\'s calls · drag to turn the planet', '']]
    : level === 2 ? [['being worked on', STATUS_CSS.running], ['scorched: a call failed', '#ff8a5c'], ['· a planet per prompt · newest on the inner orbit · bigger = more work · a moon per agent · double-click to land', '']]
    : [['running', STATUS_CSS.running], ['needs you', STATUS_CSS.waiting], [level === 0 ? '· a galaxy per project · click to mark · double-click to enter' : '· a star per session · white-hot = newest, ember = oldest · double-click to enter', '']]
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
function tab(i, text, on, color) { const t = $(`t${i}`); t.textContent = text; t.classList.toggle('on', !!on); t.style.setProperty('--c', color || '') }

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
  $('pstate').textContent = ['1/4 · UNIVERSE · PROJECTS', '2/4 · GALAXY · SESSIONS', '3/4 · SOLAR SYSTEM · PROMPTS', '4/4 · PLANET · AGENTS + TOOL CALLS'][level]
  $('hint').textContent = ['double-click or zoom into a galaxy', 'double-click or zoom into a star · esc: back', 'double-click or zoom into a planet · enter: open in Claude · esc: back', 'click an outpost or satellite for what its call returned · drag to turn the planet · esc: back'][level]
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
  const term = document.createElement('div'), list = document.createElement('div'); rowActs = new Map()
  const text = (id, ...kids) => { const box = document.createElement('div'); box.append(...kids); if ($(id).innerHTML !== box.innerHTML) $(id).replaceChildren(...box.childNodes) }
  const since = (cls, t) => { const s = el(cls, `${took(t)}…`); s.dataset.since = t.startedAt; return s }
  const pingRows = keep => {
    for (const f of feed.filter(keep).slice(-13)) {
      const n = byId.get(f.appId); if (!n) continue
      term.append(row('', el('t', hms(f.at)), el(`tool ${catOf(f.tool)}`, toolName(f.tool)), el('what', n.session.title), el('meta', n.cluster.project.name)))
    }
    if (!term.childElementCount) term.append(row('', el('t', 'no tool calls yet: this fills in as sessions with the mod loaded work')))
  }
  // the log of calls: newest at the bottom; output under the selected call, else under the last few that finished
  const taskRows = all => {
    // The same rows whether or not one is open, so opening a call moves nothing above it. (A call
    // picked on the map that is older than these is shown with its neighbours instead.)
    const sel = tasks.get(selected), at = sel ? all.indexOf(sel) : -1
    const shown = at >= 0 && at < all.length - 16 ? all.slice(Math.max(0, at - 7), at + 9) : all.slice(-16)
    const withOut = new Set(all.filter(t => t.output && t.kind !== 'agent').slice(-2).map(t => t.id))
    for (const t of shown) {
      const s = taskStatus(t), a = agentOf(t), open = t === sel && at >= 0
      const r = row(`p${open ? ' sel' : ''}`, el('t', hms(t.startedAt)), el(`g ${s}`, GLYPH[s]), el(`tool ${t.cat ??= catOf(t.name)}`, toolName(t.name)), el('what', t.label))
      if (a) r.append(el('who', `← ${a.label}`))
      r.append(s === 'running' ? since('meta running', t) : el(`meta ${s}`, s === 'stopped' ? 'stopped' : took(t)))
      if (level === 3) press(r, 't' + t.id, () => { selected = selected === t.id ? null : t.id; panels() })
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
        if (t.output) for (const line of t.output.split('\n')) term.append(row(`out full${s === 'error' ? ' bad' : ''}`, el('', line)))
      } else if (withOut.has(t.id) && t.output) for (const line of t.output.split('\n').slice(0, 2)) term.append(row(`out${s === 'error' ? ' bad' : ''}`, el('', line)))
    }
  }
  const tally = all => Object.keys(CAT).map(c => [c, all.filter(t => (t.cat ??= catOf(t.name)) === c).length]).filter(x => x[1]).map(([c, n]) => { const s = el('', ''); s.append(el(c, c), ` ${n}`); return s })
  let foot = []
  if (level === 0) {
    const run = sessions.filter(n => n.session.status === 'running').length, wait = sessions.filter(n => n.session.status === 'waiting').length
    tab(0, `● RUNNING ${run}`, run, STATUS_CSS.running); tab(1, `◆ NEEDS YOU ${wait}`, wait, STATUS_CSS.waiting); tab(2, `PROJECTS ${clusters.length}`, 1); tab(3, `SESSIONS ${sessions.length}`, 1)
    text('h-term', '> activity ', el('', '# tool calls across every session'))
    pingRows(() => true)
    text('h-list', '> galaxies ', el('', '# projects, newest first'))
    for (const c of clusters.slice().sort((a, b) => b.project.lastAt - a.project.lastAt)) {
      const r = row('p', el('g', '●'), el('name', c.project.name), el('meta', plural(c.project.sessions.length, 'session')))
      r.firstChild.style.color = `rgb(${css(c.tint)})`
      if (c.waiting) r.append(el('waiting', `◆ ${c.waiting}`)); if (c.running) r.append(el('running', `● ${c.running}`))
      r.append(el('t', c.project.lastAt ? ago(Date.now() - c.project.lastAt) : 'new'))
      press(r, c.project.path, () => go(1, c)); list.append(r)
    }
  } else if (level === 1) {
    const c = focusC
    tab(0, `● RUNNING ${c.running}`, c.running, STATUS_CSS.running); tab(1, `◆ NEEDS YOU ${c.waiting}`, c.waiting, STATUS_CSS.waiting); tab(2, `SESSIONS ${c.project.sessions.length}`, 1); tab(3, `ACTIVE ${c.project.lastAt ? ago(Date.now() - c.project.lastAt) : 'never'}`, 1)
    text('h-term', `> activity --project ${c.project.name} `, el('', '# tool calls in this project'))
    pingRows(f => byId.get(f.appId)?.cluster === c)
    text('h-list', '> stars ', el('', '# sessions, newest first · click one for its prompts'))
    for (const n of c.nodes) {
      const s = n.session
      const r = row('p', el(`g ${s.status}`, s.status === 'running' ? '●' : s.status === 'waiting' ? '◆' : '·'), el('name', s.title), el(`meta ${s.status}`, s.status === 'done' ? '' : s.status === 'waiting' ? 'needs you' : 'running'), el('t', ago(Date.now() - s.ranAt)))
      press(r, n.id, () => go(2, n)); list.append(r)
    }
  } else if (level === 2) {
    const all = [...tasks.values()].sort((a, b) => a.startedAt - b.startedAt)
    const run = all.filter(t => taskStatus(t) === 'running').length, bad = all.filter(t => t.status === 'error').length
    tab(0, `▶ RUNNING ${run}`, run, STATUS_CSS.running); tab(1, `PROMPTS ${prompts.length}`, 1); tab(2, `TOOL CALLS ${all.filter(t => t.kind !== 'agent' && catOf(t.name) !== 'reply').length}`, 1); tab(3, `✗ FAILED ${bad}`, bad, STATUS_CSS.error)
    text('h-term', '> tasks --follow ', el('', '# every call in this session, as it happens'))
    if (!all.length) term.append(row('', el('t', watchState === 'missing' ? 'no transcript found for this session' : watchState === 'loading' ? 'reading the transcript…' : 'no tool calls in this session yet')))
    taskRows(all); foot = tally(all)
    text('h-list', '> planets ', el('', '# prompts, newest first · click one for what it set off'))
    for (const p of prompts.slice().reverse()) {
      const live = promptLive(p)
      const r = row('p', el(`g ${live ? 'running' : p.failed ? 'error' : 'done'}`, live ? '▶' : p.failed ? '✗' : '·'), el('name', p.text), el('meta', did(p)), el('t', hms(p.at)))
      press(r, 'p' + p.id, () => go(3, p)); list.append(r)
    }
    if (!prompts.length) list.append(row('', el('t', watchState === 'loading' ? 'reading the transcript…' : 'no prompts found')))
  } else {
    const st = chain.map(taskStatus), count = v => st.filter(x => x === v).length
    const agents = chain.filter(t => t.kind === 'agent'), calls = chain.filter(t => t.kind !== 'agent' && t.cat !== 'reply').length
    tab(0, `▶ RUNNING ${count('running')}`, count('running'), STATUS_CSS.running); tab(1, `AGENTS ${agents.length}`, agents.length, CAT_CSS.agent); tab(2, `TOOL CALLS ${calls}`, 1); tab(3, `✗ FAILED ${count('error')}`, count('error'), STATUS_CSS.error)
    text('h-term', '> tasks --prompt ', el('', '# each call this prompt set off, its state and what it returned'))
    if (!chain.length) term.append(row('', el('t', thought.was ? 'nothing yet: Claude is still thinking' : 'nothing recorded for this prompt')))
    taskRows(chain); foot = tally(chain)
    if (thought.was) term.append(row('', el('t', hms(Date.now()).slice(0, 5) + '   '), el('g other', '…'), el('what', 'thinking')))
    text('h-list', '> launch pads ', el('', '# the agents and their satellites, and the main route'))
    const mine = chain.filter(t => t.kind !== 'agent' && !t.up && t.cat !== 'reply'), mineLive = mine.filter(t => taskStatus(t) === 'running').length
    list.append(row('', el(`g ${promptLive(focusP) ? 'running' : 'done'}`, '●'), el('name', 'main route'), el('meta', plural(mine.length, 'call')), el('running', mineLive ? `▶ ${mineLive}` : '')))
    for (const a of agents.slice().reverse()) {
      const s = taskStatus(a), kids = chain.filter(t => t.parent === a.id)
      const r = row(`p${a.id === selected ? ' sel' : ''}`, el(`g ${s}`, GLYPH[s]), el('name', `${'  '.repeat(a.depth)}${a.label || 'agent'}`), el('t', a.agentType), el('meta', plural(kids.length, 'call')), s === 'running' ? since('running', a) : el(s, took(a)))
      press(r, 'a' + a.id, () => { selected = selected === a.id ? null : a.id; panels() }); list.append(r)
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
  else { if (level === 0 && first) cam.tDist = overviewDist(); if (level >= 2) recount(); chrome() }
}
function onActivity(e) {
  feed.push({ at: e.at, appId: e.appId, tool: e.label || e.kind }); if (feed.length > 200) feed.shift()
  const n = byId.get(e.appId)
  // one quiet ring per session every few seconds, however fast it is calling tools
  const t = performance.now()
  if (n && !e.replay && level === 1 && n.cluster === focusC && t - (n.pingAt || 0) > 4000) { n.pingAt = t; rings.push({ node: n, at: t, color: STATUS.running }) }
  if (level < 2) panels()
}
// the whole of a session, on zooming into it: its prompts unfurl from the centre, newest first
function onTasks(d) {
  if (!focusS || d.appId !== focusS.id) return
  wake()
  const keep = new Map(prompts.map(p => [p.id, p])), had = tasks
  busy = !!d.busy
  tasks = new Map(d.items.map(t => { const old = had.get(t.id); return [t.id, old ? Object.assign(old, t) : t] }))
  prompts = (d.prompts || []).map(p => keep.get(p.id) ? Object.assign(keep.get(p.id), p) : body({ type: 'prompt', ...p }))
  layoutPrompts(); recount(); watchState = 'ready'
  // on the way to a session's active prompt: its prompts have just arrived, so carry on into the newest
  if (jump === focusS.id) { jump = null; if (prompts.length && level === 2) { for (const p of prompts) stepBody(p, 0, focusS.pos); return go(3, prompts[prompts.length - 1]) } }
  for (const p of prompts) if (!keep.has(p.id)) p.wait = Math.min(1.2, p.k * .018)
  if (level === 3) { focusP = prompts.find(p => p.id === focusP.id) || null; if (focusP) buildChain(false); else return go(2, focusS) }
  chrome()
}
function onTask(d) {
  if (!focusS || d.appId !== focusS.id) return
  wake()
  const old = tasks.get(d.item.id)
  if (old) Object.assign(old, d.item); else tasks.set(d.item.id, d.item)
  recount()
  // a new call in the prompt you are looking at grows into its chain
  if (!old && level === 3 && d.item.prompt === focusP.id) buildChain(false)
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
  recount(); panels()
}
function connect() {
  const es = new EventSource(`/events?token=${TOKEN}`)
  es.addEventListener('open', () => { if (level >= 2) api('/watch', { appId: focusS.id }) })
  es.addEventListener('state', m => { $('link').style.color = 'var(--run)'; onState(JSON.parse(m.data)) })
  es.addEventListener('activity', m => onActivity(JSON.parse(m.data)))
  es.addEventListener('tasks', m => onTasks(JSON.parse(m.data)))
  es.addEventListener('task', m => onTask(JSON.parse(m.data)))
  es.addEventListener('prompt', m => onPrompt(JSON.parse(m.data)))
  es.addEventListener('busy', m => { const d = JSON.parse(m.data); if (focusS && d.appId === focusS.id) busy = !!d.busy })
  es.onerror = () => {
    $('link').style.color = 'var(--wait)'
    // a restarted server has a new token: pick it up with a fresh page
    if (es.readyState === EventSource.CLOSED) { es.close(); const retry = () => fetch('/health').then(r => r.ok ? location.reload() : setTimeout(retry, 3000)).catch(() => setTimeout(retry, 3000)); setTimeout(retry, 2000) }
  }
}
setInterval(() => { $('clock').textContent = new Date().toTimeString().slice(0, 8); for (const s of document.querySelectorAll('[data-since]')) s.textContent = `${took({ startedAt: +s.dataset.since })}…` }, 1000)
if (DEMO) document.title = 'Session Map (demo)'
resize(); build([]); chrome(); connect(); requestAnimationFrame(frame)
window.__map = { go, jumpTo, mark, state: () => ({ level, focus, hover, clusters, sessions, prompts, chain, cam, focusS, focusP, thought }) } // for trying things from the console

