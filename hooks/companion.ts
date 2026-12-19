// The Observatory map: a companion window drawn outside the app, fed from here.
//
// The mod is the side that calls out. It starts companion/server.mjs (a localhost-only
// server) on demand, posts what it knows, and the window reads that over SSE. Until
// someone asks for the map nothing is started and a push is one failed file read.

import type { EngineInterface } from 'claude-code'

import { findNode, openUrl } from './host'
import type { Host } from './host'
import type { Project } from '../types'

type Info = { port: number; token: string }

const START_TRIES = 20
const EVENT_GAP_MS = 350

let info: Info | undefined
let lastState = ''
let lastEventAt = 0

const infoPath = (home: string) => `${home}/.claude/observatory/server.json`

async function readInfo($: EngineInterface, home: string): Promise<Info | undefined> {
  const text = await $.fs.read(infoPath(home)).catch(() => undefined)
  if (typeof text !== 'string') return undefined
  try {
    const d = JSON.parse(text)
    const ok = Number.isInteger(d?.port) && d.port > 1023 && d.port < 65536 && typeof d.token === 'string' && /^[a-f0-9]{16,}$/.test(d.token)
    return ok ? { port: d.port, token: d.token } : undefined
  } catch {
    return undefined
  }
}

const base = (i: Info) => `http://127.0.0.1:${i.port}`

async function isUp($: EngineInterface, i: Info): Promise<boolean> {
  const r = await $.http.fetch(`${base(i)}/health`, { timeoutMs: 1500 }).catch(() => undefined)
  return r?.ok === true && r.text.includes('observatory')
}

async function post($: EngineInterface, home: string, path: string, body: unknown): Promise<boolean> {
  info ??= await readInfo($, home)
  if (!info) return false
  const r = await $.http
    .fetch(`${base(info)}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-map-token': info.token },
      body: JSON.stringify(body),
      timeoutMs: 3000,
    })
    .catch(() => undefined)
  if (r?.ok) return true
  // gone, or restarted with a new token: look again next time, and send everything
  info = undefined
  lastState = ''
  return false
}

/** What the map draws: no more of a session than its title, time and state. */
export function mapState(projects: Project[]) {
  return {
    projects: projects.map(p => ({
      path: p.path,
      name: p.name,
      parent: p.parent,
      lastAt: p.lastAt,
      sessions: p.sessions.map(s => ({ appId: s.appId, title: s.title, ranAt: s.ranAt, status: s.status })),
    })),
  }
}

export async function pushState($: EngineInterface, home: string, projects: Project[], force = false) {
  const state = mapState(projects)
  const text = JSON.stringify(state)
  if (!force && text === lastState) return
  if (await post($, home, '/state', state)) lastState = text
}

/** A tool call in this session: the map pings its node. Only the tool's name leaves. */
export async function pushEvent($: EngineInterface, home: string, appId: string | undefined, kind: string, label: string) {
  if (!appId || !info) return // no server seen yet: the next state push finds one
  const now = await $.clock.now()
  if (now - lastEventAt < EVENT_GAP_MS) return
  lastEventAt = now
  await post($, home, '/event', { appId, kind, label })
}

async function ensureServer($: EngineInterface, host: Host): Promise<Info | string> {
  const home = host.home
  let i = await readInfo($, home)
  if (i && (await isUp($, i))) return i
  const node = await findNode($, host)
  if (!node) return 'The map needs Node.js, and none was found'
  // Detached on purpose: the window is shared by every session and outlives this one.
  // --detach has the server start a copy of itself cut loose from this process and return,
  // the same way on every system. It leaves by itself after 30 idle minutes.
  const script = `${$.plugin.root}/companion/server.mjs`
  const started = await $.process.run([node, script, '--detach'], { timeoutMs: 10_000 }).catch(() => undefined)
  if (!started || started.exitCode !== 0) return 'Could not start the map server'
  for (let n = 0; n < START_TRIES; n++) {
    await $.clock.sleep(250)
    i = await readInfo($, home)
    if (i && (await isUp($, i))) return i
  }
  return 'The map server did not come up'
}

/** Start the server if it is not running, send it everything, open the window. */
export async function openMap($: EngineInterface, host: Host, projects: Project[]): Promise<string> {
  const got = await ensureServer($, host)
  if (typeof got === 'string') return got
  info = got
  await pushState($, host.home, projects, true)
  const url = `${base(got)}/`
  // The server opens it: a chromeless window of its own where Chrome (or, on Windows, Edge)
  // is installed, else a browser tab. A browser started from here would be held to this
  // call's timeout.
  const shown = await $.http
    .fetch(`${url}window`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-map-token': got.token }, body: '{}', timeoutMs: 15_000 })
    .catch(() => undefined)
  if (shown?.ok) {
    if (shown.text.includes('"how":"window"')) return 'Observatory map opened.'
    if (shown.text.includes('"how":"tab"')) return 'Observatory map opened in your browser.'
  }
  // a server from before it could do that, still running
  return (await openUrl($, host, url)) ? 'Observatory map opened in your browser.' : `Could not open a window. The map is at ${url}`
}
