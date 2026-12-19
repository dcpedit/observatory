#!/usr/bin/env node
// Observatory's companion: a tiny localhost server the mod pushes to and the map
// window reads from. No dependencies.
//
//   mod ──POST /state, /event──▶ server ──SSE /events──▶ window
//   window ──POST /open, /new──▶ server ──a claude:// link──▶ the desktop app
//   window ──POST /watch──▶ server tails that session's transcript ──SSE──▶ window
//
// The mod says which sessions exist. What one session is doing (its tool calls and
// agents) the server reads itself, from the transcript Claude Code writes as it goes:
// that covers every session, with or without the mod, and what ran before the map opened.
//
// Only ever listens on 127.0.0.1. Every write needs the token in server.json (yours alone to read),
// which the mod reads from disk and the page gets inlined, so another web page can
// neither push fake state nor open sessions.

import { endsTurn } from './turn.mjs'
import { demoProjects, isDemoId } from './demo.mjs'
import { seed } from './demo-seed.mjs'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { appDataRoots, appWindowBrowsers, openUrlArgv, segments } from './platform.mjs'
import { execFile, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, statSync, openSync, readSync, closeSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const PORT = Number(opt('port', process.env.OBSERVATORY_PORT ?? 47615))
const DATA = opt('data', join(homedir(), '.claude', 'observatory'))
const INFO = join(DATA, 'server.json')
const HERE = dirname(fileURLToPath(import.meta.url))
const PAGE = join(HERE, 'space.html') // the map, as a universe
const STATIC = { '/space/': join(HERE, 'space'), '/vendor/': join(HERE, 'vendor') } // the page's own code, and three.js
const IDLE_EXIT_MS = 30 * 60_000
const MAX_BODY = 2 * 1024 * 1024
const DEMO = flag('demo')

// --detach: start a copy of this server cut loose from whoever asked, and return. The mod
// starts the map this way, since the window is shared by every session and outlives each.
if (flag('detach')) {
  const rest = process.argv.slice(1).filter(a => a !== '--detach')
  spawn(process.execPath, rest, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  process.exit(0)
}

// ── what the system does for us: open a link, show the map in a window of its own
const HOST = {
  platform: platform(),
  home: homedir(),
  appData: process.env.APPDATA,
  localAppData: process.env.LOCALAPPDATA,
  xdgConfig: process.env.XDG_CONFIG_HOME,
  programFiles: process.env.ProgramFiles,
  programFilesX86: process.env['ProgramFiles(x86)'],
}
const openUrl = (url, done = () => {}) => {
  const [cmd, ...rest] = openUrlArgv(HOST.platform, url)
  execFile(cmd, rest, { windowsHide: true }, err => done(err))
}
// A chromeless window where a browser that can draw one is installed, else a browser tab.
function openWindow(url, done) {
  const tab = () => openUrl(url, err => done(err ? undefined : 'tab'))
  const size = '--window-size=920,1100'
  if (HOST.platform === 'darwin') return execFile('open', ['-na', 'Google Chrome', '--args', `--app=${url}`, size], err => (err ? tab() : done('window')))
  const browser = appWindowBrowsers(HOST).find(p => existsSync(p))
  if (!browser) return tab()
  // the browser lives on after us: nothing of ours is held open by it
  const child = spawn(browser, [`--app=${url}`, size], { detached: true, stdio: 'ignore' })
  child.once('error', tab)
  child.once('spawn', () => (child.unref(), done('window')))
}

const token = randomBytes(24).toString('hex')
const clients = new Set()
let state = { projects: [], at: 0 }
const recent = [] // the last events, replayed to a window that opens late
let lastPush = Date.now()

const isSessionId = id => typeof id === 'string' && /^local_[A-Za-z0-9-]{1,64}$/.test(id)
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')

// Keep only what the map draws, whatever was posted.
function cleanState(body) {
  const projects = []
  for (const p of Array.isArray(body?.projects) ? body.projects.slice(0, 200) : []) {
    if (typeof p?.path !== 'string') continue
    projects.push({
      path: clip(p.path, 400),
      name: clip(p.name, 120),
      parent: clip(p.parent, 300),
      lastAt: Number(p.lastAt) || 0,
      sessions: (Array.isArray(p.sessions) ? p.sessions.slice(0, 80) : [])
        .filter(s => isSessionId(s?.appId))
        .map(s => ({
          appId: s.appId,
          title: clip(s.title, 160),
          ranAt: Number(s.ranAt) || 0,
          status: ['running', 'waiting', 'done'].includes(s.status) ? s.status : 'done',
        })),
    })
  }
  return { projects, at: Date.now() }
}

function cleanEvent(body) {
  if (!isSessionId(body?.appId)) return undefined
  return { appId: body.appId, kind: clip(body.kind, 24) || 'event', label: clip(body.label, 160), at: Date.now() }
}

function send(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of clients) res.write(frame)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const parts = []
    req.on('data', c => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('too large'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => {
      try {
        resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {})
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`)
  // A page on another site resolving its own name to 127.0.0.1 arrives with its Host.
  const host = req.headers.host ?? ''
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return json(res, 403, { error: 'host' })

  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, app: 'observatory', clients: clients.size })

  if (req.method === 'GET' && url.pathname === '/') {
    const html = readFileSync(PAGE, 'utf8').replace('__TOKEN__', token).replace('"__DEMO__"', DEMO ? 'true' : 'false')
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    return res.end(html)
  }
  // The page's scripts: plain files from two folders beside this one, and nothing else on the disk.
  for (const [prefix, dir] of Object.entries(STATIC)) {
    if (req.method !== 'GET' || !url.pathname.startsWith(prefix)) continue
    const rel = url.pathname.slice(prefix.length)
    if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]*\.js$/.test(rel) || rel.includes('..')) return json(res, 404, { error: 'not found' })
    try {
      const file = readFileSync(join(dir, rel))
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': prefix === '/vendor/' ? 'max-age=86400' : 'no-store' })
      return res.end(file)
    } catch {
      return json(res, 404, { error: 'not found' })
    }
  }

  const given = req.headers['x-map-token'] ?? url.searchParams.get('token')
  if (given !== token) return json(res, 401, { error: 'token' })

  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`)
    for (const e of recent) res.write(`event: activity\ndata: ${JSON.stringify({ ...e, replay: true })}\n\n`)
    if (watch) res.write(`event: tasks\ndata: ${JSON.stringify(snapshot())}\n\n`)
    clients.add(res)
    req.on('close', () => clients.delete(res))
    return
  }

  if (req.method !== 'POST') return json(res, 404, { error: 'not found' })
  let body
  try {
    body = await readBody(req)
  } catch {
    return json(res, 400, { error: 'body' })
  }

  if (url.pathname === '/state') {
    state = cleanState(body)
    lastPush = Date.now()
    send('state', state)
    return json(res, 200, { ok: true, clients: clients.size })
  }
  if (url.pathname === '/event') {
    const e = cleanEvent(body)
    if (!e) return json(res, 400, { error: 'event' })
    lastPush = Date.now()
    recent.push(e)
    if (recent.length > 40) recent.shift()
    send('activity', e)
    return json(res, 200, { ok: true })
  }
  // The window asking for a session: the one thing that reaches outside the map.
  if (url.pathname === '/open') {
    if (!isSessionId(body?.appId)) return json(res, 400, { error: 'session' })
    if (DEMO || isDemoId(body.appId)) return json(res, 200, { ok: false, demo: true })
    openUrl(`claude://code/continue?session=${body.appId}`, err => json(res, err ? 500 : 200, { ok: !err }))
    return
  }
  // A new session in a project the mod told us about, and no other folder.
  if (url.pathname === '/new') {
    const path = state.projects.find(p => p.path === body?.path)?.path
    if (!path) return json(res, 400, { error: 'project' })
    if (DEMO) return json(res, 200, { ok: false, demo: true })
    openUrl(`claude://code/new?folder=${encodeURIComponent(path)}`, err => json(res, err ? 500 : 200, { ok: !err }))
    return
  }
  // The mod asking for the map's own window.
  if (url.pathname === '/window') {
    openWindow(`http://127.0.0.1:${PORT}/`, how => json(res, how ? 200 : 500, { ok: !!how, how }))
    return
  }
  // The window zoomed into a session (or back out, with no appId).
  if (url.pathname === '/watch') {
    if (body?.appId == null) return stopWatch(), json(res, 200, { ok: true })
    if (!isSessionId(body.appId)) return json(res, 400, { error: 'session' })
    const ok = startWatch(body.appId)
    if (ok) send('tasks', snapshot())
    return json(res, ok ? 200 : 404, { ok })
  }
  return json(res, 404, { error: 'not found' })
})

// ── one session's tasks, read from its transcript as it grows
// Where the desktop app keeps its session records: one folder on macOS, one of a few on Windows.
function appSessionDirs() {
  const { fixed, scans } = appDataRoots(HOST)
  const roots = [...fixed]
  for (const s of scans) for (const name of safeList(s.dir)) if (name.startsWith(s.prefix)) roots.push(join(s.dir, name) + s.suffix)
  return roots.map(r => join(r, 'claude-code-sessions')).filter(d => existsSync(d))
}
const CONFIG = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const FIRST_READ = 32 * 1024 * 1024 // of a long transcript, the end
const KEEP = 3000
const AGENT_TOOLS = new Set(['Agent', 'Task'])
let watch = null // { appId, main, subDir, files: Map<path, { offset, owner }>, tasks: Map, prompt, dirty: Set, timer }

function findRecord(appId) {
  for (const dir of appSessionDirs())
    for (const account of safeList(dir))
      for (const org of safeList(join(dir, account))) {
        const file = join(dir, account, org, `${appId}.json`)
        if (!existsSync(file)) continue
        try {
          const d = JSON.parse(readFileSync(file, 'utf8'))
          if (typeof d.cliSessionId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(d.cliSessionId) && typeof d.cwd === 'string') return { cliId: d.cliSessionId, cwd: d.cwd }
        } catch {}
      }
  return undefined
}
function safeList(dir) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

// the first line of something, cut between words when it is too long (never through one)
const firstLine = (v, n) => {
  const line = (String(v ?? '').split('\n').find(l => l.trim()) ?? '').trim()
  if (line.length <= n) return line
  const cut = line.lastIndexOf(' ', n)
  return line.slice(0, cut > n * 0.5 ? cut : n).trimEnd()
}
const tail2 = path => segments(String(path ?? '')).slice(-2).join('/')
// What a call is about, in a few words: the command, the file, the pattern.
function labelOf(name, input) {
  const i = input && typeof input === 'object' ? input : {}
  if (AGENT_TOOLS.has(name)) return firstLine(i.description ?? i.prompt, 80)
  if (name === 'Bash') return firstLine(i.description ?? i.command, 100)
  if (i.file_path || i.notebook_path) return tail2(i.file_path ?? i.notebook_path)
  if (i.pattern) return firstLine(i.pattern, 80)
  if (i.query) return firstLine(i.query, 80)
  if (i.url) return firstLine(i.url, 80)
  if (i.skill) return firstLine(i.skill, 60)
  const text = Object.values(i).find(v => typeof v === 'string' && v.trim())
  return text ? firstLine(text, 80) : ''
}
// The whole of what a call was about, for when its row is opened: the full command, path or prompt.
function detailOf(name, input) {
  const i = input && typeof input === 'object' ? input : {}
  const one = v => clip(String(v ?? '').trim(), 700)
  let text
  if (AGENT_TOOLS.has(name)) text = [i.description, i.prompt].filter(Boolean).map(one).join('\n')
  else if (name === 'Bash') text = [i.description, i.command ? `$ ${one(i.command)}` : ''].filter(Boolean).join('\n')
  else if (i.file_path || i.notebook_path) text = one(i.file_path ?? i.notebook_path)
  else if (i.pattern) text = [one(i.pattern), i.path ? `in ${one(i.path)}` : '', i.glob ? `files ${one(i.glob)}` : ''].filter(Boolean).join('  ')
  else text = Object.entries(i).filter(([, v]) => typeof v === 'string' && v.trim()).slice(0, 4).map(([k, v]) => `${k}: ${one(v)}`).join('\n')
  return clip(text, 900)
}
function outputOf(content) {
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map(b => (typeof b?.text === 'string' ? b.text : b?.type === 'image' ? '[image]' : '')).join('\n') : ''
  return text.split('\n').map(l => l.trimEnd()).filter(l => l.trim()).slice(0, 12).map(l => clip(l, 240)).join('\n')
}

function parseLine(w, line, owner) {
  if (!line.includes('"type":"assistant"') && !line.includes('"type":"user"')) return
  let d
  try {
    d = JSON.parse(line)
  } catch {
    return
  }
  if (d.type !== 'assistant' && d.type !== 'user') return
  const content = d.message?.content
  const at = Date.parse(d.timestamp) || Date.now()
  if (d.type === 'assistant') {
    // the main loop is at work until it says it has finished its turn; between calls that is Claude thinking
    if (owner === null) setBusy(w, !(d.message?.stop_reason && d.message.stop_reason !== 'tool_use'))
    // What Claude says is part of the chain too: a note on the way to a call, or the reply that ends
    // the turn. A prompt answered without any tools still ends in something: its reply.
    const texts = (Array.isArray(content) ? content : []).filter(b => b?.type === 'text' && typeof b.text === 'string' && b.text.trim())
    if (texts.length && typeof d.uuid === 'string' && !w.tasks.has(d.uuid)) {
      const said = texts.map(b => b.text.trim()).join('\n'), final = endsTurn(d)
      w.tasks.set(d.uuid, { id: d.uuid, prompt: owner === null ? promptFor(w, at) : '', kind: 'tool', name: final ? 'Reply' : 'Note', label: firstLine(said, 100), detail: clip(said, 900), agentType: '', parent: owner, status: 'done', startedAt: at, endedAt: at, output: '' })
      w.dirty.add(d.uuid)
    }
    for (const b of Array.isArray(content) ? content : []) {
      if (b?.type !== 'tool_use' || typeof b.id !== 'string' || typeof b.name !== 'string' || w.tasks.has(b.id)) continue
      const agent = AGENT_TOOLS.has(b.name)
      w.tasks.set(b.id, { id: b.id, prompt: owner === null ? promptFor(w, at) : '', kind: agent ? 'agent' : 'tool', name: clip(b.name, 80), label: labelOf(b.name, b.input), detail: detailOf(b.name, b.input), agentType: agent ? clip(b.input?.subagent_type, 40) : '', parent: owner, status: 'running', startedAt: at, endedAt: 0, output: '' })
      w.dirty.add(b.id)
    }
    return
  }
  const blocks = Array.isArray(content) ? content : []
  if (typeof content === 'string' || !blocks.some(b => b?.type === 'tool_result')) {
    // What the app wraps around a message (a reminder, a slash command's echo) comes off the front;
    // what is left is what the person typed, if anything.
    let said = typeof content === 'string' ? content : blocks.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
    for (let i = 0; i < 12 && typeof said === 'string'; i++) { const cut = said.replace(/^\s*<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>\s*/, ''); if (cut === said) break; said = cut }
    // the person's own words, not what the app wrote for them: each one starts a new prompt,
    // and every call the main loop makes until the next belongs to it
    if (owner === null && !d.isMeta && !d.isCompactSummary && !d.isSidechain && typeof said === 'string' && said.trim() && !said.startsWith('<') && !said.trim().startsWith('[Request interrupted')) {
      const id = typeof d.uuid === 'string' ? d.uuid : `p${w.prompts.length}`
      if (!w.prompts.some(x => x.id === id)) {
        w.prompts.push({ id, text: clip(said.trim().replace(/\s+/g, ' '), 300), at })
        w.promptNow = id
        w.promptsDirty.add(id)
      }
      setBusy(w, true)
    } else if (owner === null && typeof said === 'string' && said.trim().startsWith('[Request interrupted')) {
      setBusy(w, false)
      const prompt = w.prompts.at(-1)
      if (prompt) { prompt.interrupted = true; w.promptsDirty.add(prompt.id) }
    }
    return
  }
  if (owner === null) setBusy(w, true)
  for (const b of Array.isArray(content) ? content : []) {
    if (b?.type !== 'tool_result') continue
    const t = w.tasks.get(b.tool_use_id)
    if (!t) continue
    t.output = outputOf(b.content)
    t.endedAt = at
    // an agent sent to the background answers at once and works on: its meta file says when it ends
    if (t.kind === 'agent' && !b.is_error) t.answered = true
    else t.status = b.is_error ? 'error' : 'done'
    w.dirty.add(t.id)
  }
}

function readNew(w, path, first) {
  const f = w.files.get(path)
  let size
  try {
    size = statSync(path).size
  } catch {
    return
  }
  if (size < f.offset) f.offset = 0
  if (size === f.offset) return
  let skipPartial = false
  if (first && size - f.offset > FIRST_READ) {
    f.offset = size - FIRST_READ
    skipPartial = true
  }
  const buf = Buffer.alloc(Math.min(size - f.offset, 32 * 1024 * 1024))
  const fd = openSync(path, 'r')
  let got
  try {
    got = readSync(fd, buf, 0, buf.length, f.offset)
  } finally {
    closeSync(fd)
  }
  // whole lines only: the rest is read again once its newline is written
  const end = buf.lastIndexOf(10, got - 1)
  if (end < 0) return
  let start = 0
  if (skipPartial) start = buf.indexOf(10) + 1
  for (const line of buf.toString('utf8', start, end).split('\n')) parseLine(w, line, f.owner)
  f.offset += end + 1
}

function pollWatch(first = false) {
  const w = watch
  if (!w) return
  if (w.demo) return demoTick(w)
  readNew(w, w.main, first)
  // each agent writes its own transcript beside a note of the call that started it
  for (const name of safeList(w.subDir)) {
    if (!name.endsWith('.meta.json')) continue
    const path = join(w.subDir, name.replace(/\.meta\.json$/, '.jsonl'))
    let meta
    try {
      meta = JSON.parse(readFileSync(join(w.subDir, name), 'utf8'))
    } catch {
      continue
    }
    if (typeof meta.toolUseId !== 'string') continue
    if (!w.files.has(path)) w.files.set(path, { offset: 0, owner: meta.toolUseId })
    readNew(w, path, first)
    const t = w.tasks.get(meta.toolUseId)
    if (t && t.status === 'running' && meta.finished === true) {
      t.status = 'done'
      t.endedAt ||= Date.now()
      w.dirty.add(t.id)
    }
  }
  // an agent with no meta file (an older transcript) ended when its call was answered
  for (const t of w.tasks.values()) if (t.kind === 'agent' && t.status === 'running' && t.answered && ![...w.files.values()].some(f => f.owner === t.id)) (t.status = 'done'), w.dirty.add(t.id)
  flush(w, first)
}

function setBusy(w, busy) {
  if (w.busy !== busy) (w.busy = busy), (w.busyDirty = true)
}
// calls read before any prompt was (the start of a long transcript is skipped) still need a home
function promptFor(w, at) {
  if (w.promptNow) return w.promptNow
  if (!w.prompts.some(x => x.id === 'earlier')) (w.prompts.unshift({ id: 'earlier', text: '(earlier in this session)', at }), w.promptsDirty.add('earlier'))
  return 'earlier'
}
// an agent's calls belong to the prompt its agent was started under
function promptOf(t) {
  for (let hop = 0; t && hop < 12; hop++) { if (t.prompt) return t.prompt; t = watch.tasks.get(t.parent) }
  return ''
}
const wire = t => ({ id: t.id, prompt: promptOf(t), kind: t.kind, name: t.name, label: t.label, detail: t.detail === t.label ? '' : t.detail || '', agentType: t.agentType, parent: t.parent, status: t.status, startedAt: t.startedAt, endedAt: t.endedAt, output: t.output })
function snapshot() {
  const all = [...watch.tasks.values()].sort((a, b) => a.startedAt - b.startedAt)
  const keep = new Set(all.slice(-KEEP).map(t => t.id))
  // an agent stays for as long as any of its calls does
  for (const t of all) if (keep.has(t.id) && t.parent) keep.add(t.parent)
  return { appId: watch.appId, busy: watch.busy, prompts: watch.prompts, items: all.filter(t => keep.has(t.id) || t.kind === 'agent').map(wire) }
}
function flush(w, first) {
  if (!first) {
    for (const id of w.dirty) send('task', { appId: w.appId, item: wire(w.tasks.get(id)) })
    for (const id of w.promptsDirty) send('prompt', { appId: w.appId, item: w.prompts.find(x => x.id === id) })
  }
  w.dirty.clear()
  if (!first && w.busyDirty) send('busy', { appId: w.appId, busy: w.busy })
  w.busyDirty = false
  w.promptsDirty.clear()
}

function startWatch(appId) {
  if (watch?.appId === appId) return true
  stopWatch()
  const w = { appId, files: new Map(), tasks: new Map(), prompts: [], promptNow: '', promptsDirty: new Set(), dirty: new Set(), busy: false, busyDirty: false }
  if (DEMO) w.demo = demoSeed(appId)
  else {
    const rec = findRecord(appId)
    if (!rec) return false
    const dir = join(CONFIG, 'projects', rec.cwd.replace(/[^a-zA-Z0-9]/g, '-'))
    w.main = join(dir, `${rec.cliId}.jsonl`)
    w.subDir = join(dir, rec.cliId, 'subagents')
    w.files.set(w.main, { offset: 0, owner: null })
  }
  watch = w
  pollWatch(true)
  w.timer = setInterval(() => (clients.size ? pollWatch() : undefined), 500)
  return true
}
function stopWatch() {
  if (watch) clearInterval(watch.timer)
  watch = null
}

function cleanup() {
  try {
    if (existsSync(INFO) && JSON.parse(readFileSync(INFO, 'utf8')).pid === process.pid) rmSync(INFO)
  } catch {}
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => (cleanup(), process.exit(0)))

server.on('error', err => {
  // Another copy already has the port: it is the server, this one has nothing to do.
  if (err.code === 'EADDRINUSE') process.exit(0)
  console.error(err)
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  // a demo is not the server the mod should find
  if (!DEMO) {
    // Readable only by you: by these modes on macOS and Linux, and on Windows, where modes
    // mean nothing, by sitting in your profile folder, which other accounts cannot read.
    mkdirSync(DATA, { recursive: true, mode: 0o700 })
    writeFileSync(INFO, JSON.stringify({ port: PORT, token, pid: process.pid, startedAt: Date.now() }), { mode: 0o600 })
  }
  console.log(`observatory on http://127.0.0.1:${PORT}/`)
  if (DEMO) startDemo()
  if (flag('open')) openUrl(`http://127.0.0.1:${PORT}/`)
})

// Nobody pushing and nobody watching: go away.
setInterval(() => {
  if (!DEMO && clients.size === 0 && Date.now() - lastPush > IDLE_EXIT_MS) {
    cleanup()
    process.exit(0)
  }
}, 60_000).unref()
setInterval(() => send('ping', { at: Date.now() }), 25_000).unref()

// ── --demo: made-up projects, for trying the window with no session attached. The projects
// come from demo-seed.mjs, the same ones the pane's /observatory demo shows.
let demoList = [] // the expanded seed, with each session's profile
function startDemo() {
  const now = Date.now()
  demoList = demoProjects(seed, now)
  const projects = demoList.map(p => ({ ...p, sessions: p.sessions.map(({ appId, title, ranAt, status }) => ({ appId, title, ranAt, status })) }))
  state = { projects, at: now }
  const running = demoList.flatMap(p => p.sessions).filter(s => s.status === 'running')
  const tools = ['Read', 'Edit', 'Bash', 'Grep', 'Write', 'WebSearch', 'mcp__github__get_issue', 'TodoWrite']
  let n = 0
  setInterval(() => {
    const e = { appId: running[n % running.length].appId, kind: 'tool', label: tools[(n * 5) % tools.length], at: Date.now() }
    n++
    recent.push(e)
    if (recent.length > 40) recent.shift()
    send('activity', e)
  }, 1700)
}
const demoSession = appId => demoList.flatMap(p => p.sessions).find(s => s.appId === appId)

// A call: tool, what it was given, what came back, whether it failed.
const C = {
  read: ['Read', 'src/auth/token.ts', "1\texport function isExpired(token: Token, now: number) {\n2\t  return token.exp < now\n3\t}"],
  grep: ['Grep', 'refreshToken', 'src/auth/login.ts:41\nsrc/auth/token.ts:12\nsrc/api/client.ts:88'],
  glob: ['Glob', 'src/**/*.ts', 'src/auth/token.ts\nsrc/auth/login.ts\nsrc/api/client.ts\nsrc/index.ts'],
  edit: ['Edit', 'src/auth/token.ts', 'The file src/auth/token.ts has been updated.'],
  write: ['Write', 'tests/auth/token.test.ts', 'File created successfully'],
  test: ['Bash', 'Run the test suite', ' 42 pass\n 0 fail\nRan 42 tests across 9 files. [1.21s]'],
  build: ['Bash', 'Build the project', 'Built in 3.4s'],
  todo: ['TodoWrite', 'Plan the fix', 'Todos updated'],
  search: ['WebSearch', 'double-entry bookkeeping library comparison', '8 results'],
  fetch: ['WebFetch', 'https://example.com/docs/accounting', 'Fetched 14 KB'],
  issue: ['mcp__github__get_issue', 'issue 412', '{ "title": "Login loops on expired token" }'],
  ticket: ['mcp__linear__create_issue', 'Track the retry audit', '{ "id": "ENG-231" }'],
  failTest: ['Bash', 'Run the auth tests', ' 39 pass\n 3 fail\nerror: expected 200, received 401', true],
  failTsc: ['Bash', 'Type-check the project', "src/auth/token.ts(41,7): error TS2322: Type 'string' is not assignable to type 'number'.", true],
  failEdit: ['Edit', 'src/api/client.ts', 'String to replace not found in file.', true],
  ask: ['AskUserQuestion', 'Which charting library should the dashboard use?', ''],
}
const MIX = {
  everyday: [C.read, C.read, C.grep, C.glob, C.edit, C.edit, C.write, C.test, C.build, C.todo],
  failing: [C.read, C.grep, C.edit, C.failTest, C.failTsc, C.failEdit, C.test, C.failTest],
  web: [C.search, C.search, C.fetch, C.fetch, C.issue, C.ticket, C.read, C.write],
  tour: [C.read, C.grep, C.edit, C.write, C.test, C.todo, C.search, C.fetch, C.issue, C.ticket, C.failTsc],
}
const DEMO_AGENTS = ['Trace the login redirect', 'Audit retry logic', 'Find callers of refreshToken', 'Review the diff', 'Survey charting libraries']
const DEMO_PROMPTS = ['Fix the login loop on expired tokens and add a regression test', 'Why is the webhook handler timing out?', 'Rename refreshToken to renewToken everywhere', 'Add a dark theme toggle to settings', 'Write tests for the retry logic', 'Summarise what changed this week', 'Make the export respect the date filter', 'Clean up the unused imports']
const REPLY = ['Done. Here is what I found and what I changed.', 'The token check compared seconds with milliseconds, so every token looked expired.']

// What the map draws inside a demo session. prompts: how many past ones; calls: per prompt;
// agents: the chance a call is an agent, nested: that an agent starts one of its own;
// live: it keeps working while you watch (quiet: how long it thinks before its first call);
// waiting: its last prompt ends on a question to you; earlier: calls from before its first
// prompt, as a long transcript read from its end shows them.
const DEMO_PROFILES = {
  live: { prompts: 6, calls: [4, 14], agents: 0.14, nested: 0.4, mix: 'everyday', live: true, quiet: 2000 },
  thinking: { prompts: 3, calls: [3, 8], agents: 0.1, nested: 0.2, mix: 'everyday', live: true, quiet: 14000 },
  waiting: { prompts: 4, calls: [3, 9], agents: 0.1, nested: 0.2, mix: 'web', waiting: true },
  failing: { prompts: 5, calls: [4, 10], agents: 0.05, nested: 0, mix: 'failing' },
  agents: { prompts: 4, calls: [5, 10], agents: 0.5, nested: 0.7, mix: 'everyday' },
  web: { prompts: 4, calls: [3, 9], agents: 0.1, nested: 0, mix: 'web' },
  complete: { prompts: 5, calls: [4, 12], agents: 0.12, nested: 0.3, mix: 'everyday' },
  quick: { prompts: 2, calls: [0, 0], agents: 0, nested: 0, mix: 'everyday' },
  long: { prompts: 14, calls: [2, 7], agents: 0.08, nested: 0.2, mix: 'everyday', earlier: true },
  tour: { prompts: 6, calls: [6, 14], agents: 0.25, nested: 0.6, mix: 'tour' },
  filler: { prompts: 3, calls: [2, 8], agents: 0.08, nested: 0.2, mix: 'everyday' },
}

function demoSeed(appId) {
  let seed = [...appId].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const s = demoSession(appId)
  const profile = DEMO_PROFILES[s?.profile] ?? DEMO_PROFILES.filler
  // a session that last ran hours ago has its history end then, not now
  return { rnd, n: 0, profile, title: s?.title, end: s ? Math.min(s.ranAt, Date.now()) : Date.now() }
}

function demoTick(w) {
  const { rnd, profile } = w.demo
  const first = w.demo.n === 0
  const now = Date.now()
  const pool = MIX[profile.mix]
  // the newest prompt is the session's own title, as a first prompt usually names a session
  const ask = (at = now, text = DEMO_PROMPTS[w.prompts.length % DEMO_PROMPTS.length]) => {
    const id = `prompt_demo${w.prompts.length}`
    w.prompts.push({ id, text, at })
    w.promptNow = id
    w.promptsDirty.add(id)
  }
  const add = (parent, at = 0, c = pool[Math.floor(rnd() * pool.length)], prompt = w.promptNow) => {
    const id = `toolu_demo${w.demo.n++}`
    const failed = c[3] === true
    w.tasks.set(id, { id, prompt: parent ? '' : prompt, kind: 'tool', name: c[0], label: c[1], agentType: '', parent, status: at ? (failed ? 'error' : 'done') : 'running', startedAt: at || now, endedAt: at ? at + 900 : 0, output: at ? c[2] : '', out: c[2], failed })
    w.dirty.add(id)
    return id
  }
  const spawn = (at = 0, parent = null) => {
    const id = `toolu_demo${w.demo.n++}`
    w.tasks.set(id, { id, prompt: parent ? '' : w.promptNow, kind: 'agent', name: 'Agent', label: DEMO_AGENTS[Math.floor(rnd() * DEMO_AGENTS.length)], agentType: rnd() < 0.5 ? 'Explore' : 'general-purpose', parent, status: at ? 'done' : 'running', startedAt: at || now, endedAt: at ? at + 12_000 : 0, output: at ? 'Report: 3 findings.' : '' })
    w.dirty.add(id)
    return id
  }
  const say = (name, label, at = now, detail = label) => {
    const id = 'speech_demo' + w.demo.n++
    w.tasks.set(id, { id, prompt: w.promptNow, kind: 'tool', name, label, detail, agentType: '', parent: null, status: 'done', startedAt: at, endedAt: at, output: '' })
    w.dirty.add(id)
  }
  const begin = () => {
    ask(now, w.demo.title && !w.prompts.some(x => x.text === w.demo.title) ? w.demo.title : undefined)
    say('Note', 'I’ll check the relevant files first.')
    setBusy(w, true)
    w.demo.asked = now
  }
  if (first) {
    const end = w.demo.end
    const spacing = 600_000
    const t0 = end - (profile.prompts + 1) * spacing
    // calls from before the first prompt read: grouped under "(earlier in this session)"
    if (profile.earlier) for (let i = 0; i < 6; i++) add(null, t0 - (6 - i) * 20_000, undefined, promptFor(w, t0 - 130_000))
    for (let p = 0; p < profile.prompts; p++) {
      const start = t0 + p * spacing
      const newest = p === profile.prompts - 1 && !profile.waiting && !profile.live
      ask(start, newest && w.demo.title ? w.demo.title : undefined)
      const [lo, hi] = profile.calls
      const calls = lo + Math.floor(rnd() * (hi - lo + 1))
      if (calls) say('Note', 'I’ll check the relevant files first.', start + 500)
      for (let i = 0; i < calls; i++) {
        const at = start + (i + 1) * 20_000
        if (rnd() < profile.agents) {
          const a = spawn(at)
          for (let j = 0; j < 3 + Math.floor(rnd() * 6); j++) add(a, at + (j + 1) * 1500)
          if (rnd() < profile.nested) {
            const b = spawn(at + 4000, a)
            for (let j = 0; j < 3; j++) add(b, at + 5000 + j * 1500)
          }
        } else add(null, at)
      }
      say('Reply', REPLY[0], start + (calls + 2) * 20_000, REPLY.join('\n'))
    }
    if (profile.waiting) {
      // it looked around, then stopped to ask: the question is still open
      ask(end - 120_000, w.demo.title)
      say('Note', 'Let me compare the options first.', end - 119_000)
      for (let i = 0; i < 4; i++) add(null, end - 110_000 + i * 15_000)
      add(null, 0, C.ask)
      setBusy(w, false)
    } else if (profile.live) begin()
    else setBusy(w, false)
    return flush(w, true)
  }
  if (!profile.live) return flush(w, false)
  const live = [...w.tasks.values()].filter(t => t.status === 'running')
  const agents = live.filter(t => t.kind === 'agent')
  for (const t of live) {
    const age = now - t.startedAt
    if (t.kind === 'tool' && age > 1200 + rnd() * 2500) Object.assign(t, { status: t.failed ? 'error' : 'done', endedAt: now, output: t.out }), w.dirty.add(t.id)
    if (t.kind === 'agent' && age > 14_000 + rnd() * 8000 && !live.some(c => c.parent === t.id)) Object.assign(t, { status: 'done', endedAt: now, output: 'Report: 3 findings.' }), w.dirty.add(t.id)
  }
  // Let outstanding calls finish, then leave time to see the completed city.
  if (!w.busy) {
    if (now - w.demo.answered > 12_000) begin()
    return flush(w, false)
  }
  if (now - w.demo.asked > 20_000 + profile.quiet) {
    if (!live.length) {
      say('Reply', REPLY[0], now, REPLY.join('\n'))
      setBusy(w, false)
      w.demo.answered = now
    }
    return flush(w, false)
  }
  // still thinking: golden streets grow at the next site before the first call
  if (now - w.demo.asked < profile.quiet) return flush(w, false)
  const r = rnd()
  if (r < 0.1 && agents.length < 3) spawn(0, agents.length && rnd() < 0.3 ? agents[0].id : null)
  else if (r < 0.45 && agents.length) add(agents[Math.floor(rnd() * agents.length)].id)
  else if (r < 0.6 && live.filter(t => t.kind === 'tool' && !t.parent).length < 3) add(null)
  flush(w, false)
}
