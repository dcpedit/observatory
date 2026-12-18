// Pure functions: parsing the desktop app's session records and transcript tails, and
// grouping sessions into projects. No `$` here, so tests can call them directly.
//
// lastTurn / lastRunAt / statusOf are adapted from sessions-panel-mod
// (https://github.com/wendyyyanto/sessions-panel-mod, MIT, Copyright (c) 2026 wendyyyanto).

import type { Project, Session, SessionStatus } from '../types'

export type Record_ = {
  appId: string
  cliId: string
  prior: string[]
  cwd: string
  /** the folder the session was started from; differs from cwd in a worktree */
  origin: string
  title: string
  activeAt: number
  archived: boolean
}

export type Kind = 'ask' | 'instant' | 'running' | 'done'

// A turn left in flight longer than this was abandoned (crash, closed window).
export const RUN_MS = 10 * 60_000
// An Edit/Write call unanswered this long is sitting at an approval prompt.
export const PROMPT_MS = 15_000
// How far back "Recent" looks.
export const FINISHED_WINDOW_MS = 48 * 60 * 60_000

const ASKS = new Set(['AskUserQuestion', 'ExitPlanMode'])
const INSTANT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

export function isAppSessionId(id: unknown): id is string {
  return typeof id === 'string' && /^local_[A-Za-z0-9-]{1,64}$/.test(id)
}

export function parseRecord(text: string): Record_ | undefined {
  const d = JSON.parse(text)
  if (!isAppSessionId(d.sessionId) || typeof d.cliSessionId !== 'string') return undefined
  const cwd = typeof d.cwd === 'string' ? d.cwd : ''
  return {
    appId: d.sessionId,
    cliId: d.cliSessionId,
    prior: Array.isArray(d.priorCliSessionIds) ? d.priorCliSessionIds.filter((x: unknown) => typeof x === 'string') : [],
    cwd,
    origin: typeof d.originCwd === 'string' && d.originCwd ? d.originCwd : cwd,
    title: typeof d.title === 'string' && d.title ? d.title : 'Untitled session',
    activeAt: typeof d.lastActivityAt === 'number' ? d.lastActivityAt : typeof d.createdAt === 'number' ? d.createdAt : 0,
    archived: d.isArchived === true,
  }
}

// ~/.claude/projects/<folder> names a cwd with every non-alphanumeric turned into "-".
export const transcriptDir = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, '-')

// Sessions started without a folder run in a throwaway one: not a project.
export const isScratch = (path: string) => path === '' || path.includes('scratch-workspaces') || path.includes('/.claude/worktrees/')

function realMessage(line: string): any | undefined {
  if (!line.includes('"type":"assistant"') && !line.includes('"type":"user"')) return undefined
  let d
  try {
    d = JSON.parse(line)
  } catch {
    return undefined
  }
  if (d.isMeta || d.isSidechain || (d.type !== 'user' && d.type !== 'assistant')) return undefined
  if (d.type === 'user') {
    const content = d.message?.content
    const first = Array.isArray(content) ? content[0] : content
    const said: unknown = typeof first === 'string' ? first : first?.text
    if (typeof said === 'string' && (said.startsWith('<local-command') || said.startsWith('<command-'))) return undefined
  }
  return d
}

// What the last real message says: still in flight, waiting on a question, or done.
export function lastTurn(text: string): Kind {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const d = realMessage(lines[i] ?? '')
    if (!d) continue
    const message = d.message
    const content = message?.content
    if (d.type === 'assistant') {
      if (message?.stop_reason !== 'tool_use' && message?.stop_reason != null) return 'done'
      const call = Array.isArray(content) ? content.filter((b: any) => b?.type === 'tool_use').pop() : undefined
      if (call && ASKS.has(call.name)) return 'ask'
      return call && INSTANT.has(call.name) ? 'instant' : 'running'
    }
    const first = Array.isArray(content) ? content[0] : content
    const said: unknown = typeof first === 'string' ? first : first?.text
    return typeof said === 'string' && said.startsWith('[Request interrupted') ? 'done' : 'running'
  }
  return 'done'
}

// When the session last really ran (opening a session writes rows that aren't messages).
export function lastRunAt(text: string): number | undefined {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const d = realMessage(lines[i] ?? '')
    if (!d) continue
    const at = Date.parse(d.timestamp)
    if (!Number.isNaN(at)) return at
  }
  return undefined
}

export function statusOf(kind: Kind, idleMs: number): SessionStatus {
  if (kind === 'ask' || (kind === 'instant' && idleMs >= PROMPT_MS)) return 'waiting'
  return (kind === 'running' || kind === 'instant') && idleMs <= RUN_MS ? 'running' : 'done'
}

const lastSegment = (path: string) => path.split('/').filter(Boolean).pop() ?? path

export function tildify(path: string, home: string): string {
  if (home && (path === home || path.startsWith(home + '/'))) return '~' + path.slice(home.length)
  return path
}

export function parentOf(path: string): string {
  const i = path.replace(/\/+$/, '').lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

export type Live = { status: SessionStatus; ranAt?: number }

// Group the app's sessions by the folder they were started from, add the folders kept by
// hand, newest activity first.
export function buildProjects(
  records: Record_[],
  live: Map<string, Live>,
  pinned: string[],
  extra: string[],
  current: string,
  home: string,
): Project[] {
  const byPath = new Map<string, Project>()
  const ensure = (path: string, isPinned: boolean) => {
    let p = byPath.get(path)
    if (!p) {
      p = { path, name: lastSegment(path), parent: tildify(parentOf(path), home), lastAt: 0, sessions: [], isPinned }
      byPath.set(path, p)
    }
    if (isPinned) p.isPinned = true
    return p
  }
  for (const r of records) {
    if (isScratch(r.origin)) continue
    const p = ensure(r.origin, false)
    const l = live.get(r.appId)
    const ranAt = l?.ranAt ?? r.activeAt
    p.lastAt = Math.max(p.lastAt, ranAt)
    if (r.archived) continue
    const s: Session = {
      appId: r.appId,
      title: r.title,
      project: r.origin,
      ranAt,
      status: l?.status ?? 'done',
      archived: false,
      isCurrent: r.cliId === current || r.prior.includes(current),
    }
    p.sessions.push(s)
  }
  for (const path of [...pinned, ...extra]) if (path && !isScratch(path)) ensure(path, pinned.includes(path))
  const list = [...byPath.values()]
  for (const p of list) p.sessions.sort((a, b) => b.ranAt - a.ranAt)
  // pinned projects with no sessions yet go first: they were just added
  return list.sort((a, b) => (b.lastAt || Number.MAX_SAFE_INTEGER) - (a.lastAt || Number.MAX_SAFE_INTEGER))
}

// Fuzzy score: every query character in order. Name hits beat path hits; tighter and
// earlier hits score higher. undefined = no match.
function subseq(hay: string, needle: string): number | undefined {
  let at = -1
  let score = 0
  let prev = -2
  for (const ch of needle) {
    const i = hay.indexOf(ch, at + 1)
    if (i < 0) return undefined
    score += i === prev + 1 ? 3 : 1
    if (i === 0 || '/-_ .'.includes(hay[i - 1] ?? '')) score += 2
    prev = i
    at = i
  }
  return score - at * 0.01
}

export function matchProjects(list: Project[], query: string): Project[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, '')
  if (!q) return list
  const scored: { p: Project; s: number }[] = []
  for (const p of list) {
    const byName = subseq(p.name.toLowerCase(), q)
    const byPath = subseq(p.path.toLowerCase(), q)
    const s = byName !== undefined ? byName + 100 : byPath
    if (s !== undefined) scored.push({ p, s })
  }
  return scored.sort((a, b) => b.s - a.s || b.p.lastAt - a.p.lastAt).map(x => x.p)
}

// The Recent list: sessions that stopped (finished or waiting on you) lately and were not
// removed from it since. One that runs again comes back.
export function finishedOf(list: Project[], seen: Record<string, number>, since: number, now: number): Session[] {
  const out: Session[] = []
  for (const p of list)
    for (const s of p.sessions) {
      // the session the pane is in gets no special place: listed when it qualifies
      if (s.status === 'running') continue
      if (now - s.ranAt > FINISHED_WINDOW_MS || s.ranAt <= since) continue
      if (s.ranAt <= (seen[s.appId] ?? 0)) continue
      out.push(s)
    }
  return out.sort((a, b) => b.ranAt - a.ranAt)
}

// Unread: it ran after you last opened it from the pane. The session you are in is read.
export const isUnread = (s: Session, opened: Record<string, number>) => !s.isCurrent && s.ranAt > (opened[s.appId] ?? 0)

export const runningOf = (list: Project[]) =>
  list.flatMap(p => p.sessions.filter(s => s.status === 'running')).sort((a, b) => b.ranAt - a.ranAt)

export function ago(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

// A folder name typed into the pane: one path segment, nothing that escapes the parent.
export function validFolderName(name: string): string | undefined {
  const n = name.trim()
  if (!n) return 'Type a folder name'
  if (n.includes('/') || n.includes('\0')) return 'A folder name cannot contain /'
  if (n === '.' || n === '..') return 'Pick another name'
  return undefined
}

export const projectName = (path: string) => lastSegment(path)
