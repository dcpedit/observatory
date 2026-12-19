import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, Register } from 'claude-code'

import {
  ago,
  buildProjects,
  finishedOf,
  folderLabel,
  isAppSessionId,
  isUnread,
  lastRunAt,
  lastTurn,
  matchProjects,
  parentOf,
  parseRecord,
  projectName,
  runningOf,
  statusOf,
  transcriptDir,
  validFolderName,
  FINISHED_WINDOW_MS,
} from './data'
import type { Kind, Live, Record_ } from './data'
import { openMap, pushEvent, pushState } from './companion'
import { appRoots, chooseFolder as pickFolder, makeFolder, openUrl as openLink, readHost } from './host'
import type { Host } from './host'
import { isWindowsPath, joinPath } from '../companion/platform.mjs'
import { demoProjects, demoReadIds, isDemoId } from './demo'
import { drawGlance, drawRich } from './rich'
import { logoTile } from './logo'
import type { Actions, View } from './rich'
import type { PaneUi, Project, Session } from '../types'

const PANE = 'observatory'
const TITLE = 'Observatory'
const REFRESH_MS = 10_000
// With nothing new, redraw only as often as an age can change: each redraw of a pane
// someone is scrolling can move it under them.
const AGO_REDRAW_MS = 60_000
const TAIL_BYTES = 256 * 1024
const PROJECTS_SHOWN = 25
const SESSIONS_SHOWN = 6

const projects = atom({ plugin: 'observatory', key: 'projects' } as const, [] as Project[], { shape: 'projects-1' })
const seen = atom({ plugin: 'observatory', key: 'seen' } as const, {} as Record<string, number>, { shape: 'seen-1' })
const opened = atom({ plugin: 'observatory', key: 'opened' } as const, {} as Record<string, number>, { shape: 'opened-1' })
// `/observatory demo`: made-up projects in this session's pane, for screenshots
const demo = atom({ plugin: 'observatory', key: 'demo' } as const, false as boolean, { shape: 'demo-1' })
const ui = atom({ plugin: 'observatory', key: 'ui' } as const, { query: '', expanded: [], showAll: [], form: null } as PaneUi, {
  shape: 'ui-1',
})

// $.store keys, shared by every session
const K_PINNED = 'pinned'
const K_SEEN = 'seen'
const K_OPENED = 'opened'
const K_SINCE = 'since'
const K_PARENT = 'lastParent'

// caches; a reload starts them over, which only costs one full scan
const recCache = new Map<string, { mtimeMs: number; rec?: Record_ }>()
const tailCache = new Map<string, { size: number; mtimeMs: number; kind: Kind; ranAt?: number }>()
// which system this is and where its folders are; read once at session.start
let host: Host = { platform: 'darwin', home: '' }
let home = ''
let since = 0
let scanning = false
let drawnAt = 0
let drawnLook = ''
// this session's own id in the app, for the map's live pings
let currentId: string | undefined

// Demo sessions all count as recent, whatever this person cleared before.
const sinceOf = async ($: EngineInterface) => ((await read($, demo)) ? 0 : since)

// In demo nothing opens, is created or is written: it says so instead.
async function inDemo($: EngineInterface, what: string): Promise<boolean> {
  if (!(await read($, demo))) return false
  $.ui.toast(`Demo mode: ${what}. /observatory demo turns it off.`)
  return true
}

async function asStringList(v: unknown): Promise<string[]> {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

async function scanRecords($: EngineInterface): Promise<Record_[]> {
  // More than one folder only where an older install left its records behind: the newer wins.
  const byId = new Map<string, Record_>()
  for (const appRoot of await appRoots($, host)) {
    const root = `${appRoot}/claude-code-sessions`
    for (const account of await $.fs.list(root).catch(() => [])) {
      if (account.kind !== 'dir') continue
      for (const org of await $.fs.list(`${root}/${account.name}`).catch(() => [])) {
        if (org.kind !== 'dir') continue
        for (const file of await $.fs.list(`${root}/${account.name}/${org.name}`).catch(() => [])) {
          if (!file.name.startsWith('local_') || !file.name.endsWith('.json')) continue
          const path = `${root}/${account.name}/${org.name}/${file.name}`
          let hit = recCache.get(path)
          if (hit?.mtimeMs !== file.mtimeMs) {
            const rec = await $.fs.read(path).then(parseRecord).catch(() => undefined)
            hit = { mtimeMs: file.mtimeMs, rec }
            recCache.set(path, hit)
          }
          const had = hit.rec && byId.get(hit.rec.appId)
          if (hit.rec && (!had || hit.rec.activeAt > had.activeAt)) byId.set(hit.rec.appId, hit.rec)
        }
      }
    }
  }
  return [...byId.values()]
}

// Folders saved as environments in the desktop app's new-session picker.
async function presetFolders($: EngineInterface): Promise<string[]> {
  const out: string[] = []
  for (const appRoot of await appRoots($, host)) {
    const text = await $.fs.read(`${appRoot}/ccd-session-presets.json`).catch(() => undefined)
    if (typeof text !== 'string') continue
    try {
      const d = JSON.parse(text)
      for (const acct of Object.values(d?.byAccount ?? {}) as any[])
        for (const p of acct?.presets ?? []) if (p?.target?.kind === 'local' && typeof p.target.cwd === 'string') out.push(p.target.cwd)
    } catch {}
  }
  return out
}

// Running / waiting / done for the sessions active lately, from the end of their transcript.
async function liveStatus($: EngineInterface, records: Record_[], now: number): Promise<Map<string, Live>> {
  const base = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${home}/.claude`
  const live = new Map<string, Live>()
  for (const r of records) {
    if (r.archived || now - r.activeAt > FINISHED_WINDOW_MS) continue
    const path = `${base}/projects/${transcriptDir(r.cwd)}/${r.cliId}.jsonl`
    const st = await $.fs.stat(path).catch(() => undefined)
    if (!st) continue
    let hit = tailCache.get(path)
    if (hit?.size !== st.size || hit.mtimeMs !== st.mtimeMs) {
      const offset = Math.max(0, st.size - TAIL_BYTES)
      const text = await $.fs.read(path, { offset, length: st.size - offset }).catch(() => undefined)
      if (typeof text !== 'string') continue
      hit = { size: st.size, mtimeMs: st.mtimeMs, kind: lastTurn(text), ranAt: lastRunAt(text) }
      tailCache.set(path, hit)
    }
    const ranAt = Math.min(hit.ranAt ?? r.activeAt, st.mtimeMs)
    live.set(r.appId, { status: statusOf(hit.kind, now - ranAt), ranAt })
  }
  return live
}

// What the pane draws of the projects, their times left out: which there are, in what order,
// and each session's title and state.
const lookOf = (list: Project[]) =>
  JSON.stringify(list.map(p => [p.path, p.isPinned, p.sessions.map(x => [x.appId, x.title, x.status, x.isCurrent])]))

async function refresh($: EngineInterface) {
  if (scanning) return
  scanning = true
  try {
    const now = await $.clock.now()
    if (await read($, demo)) {
      // no scan, nothing pushed to the map, the real store left alone
      currentId = undefined
      const built = demoProjects(now)
      const look = lookOf(built)
      if (look !== drawnLook) await update($, projects, () => built)
      else if (now - drawnAt >= AGO_REDRAW_MS) $.ui.invalidate('ui.render')
      if (look !== drawnLook || now - drawnAt >= AGO_REDRAW_MS) drawnAt = now
      drawnLook = look
      return
    }
    const records = await scanRecords($)
    const live = await liveStatus($, records, now)
    const pinned = await asStringList(await $.store.get(K_PINNED).catch(() => undefined))
    const presets = await presetFolders($)
    const current = await $.session.id()
    const built = buildProjects(records, live, pinned, presets, current, home)
    currentId = built.flatMap(p => p.sessions).find(s => s.isCurrent)?.appId
    void pushState($, home, built).catch(() => {})
    // A running session's timestamps move on every scan. Redrawing for those alone moved the
    // pane under a person scrolling it, so only what the pane shows counts as a change; the
    // ages catch up on the slow tick below.
    const look = lookOf(built)
    const changed = look !== drawnLook
    drawnLook = look
    if (changed) await update($, projects, () => built)
    else if (now - drawnAt >= AGO_REDRAW_MS) $.ui.invalidate('ui.render') // the "ago" times still move
    if (changed || now - drawnAt >= AGO_REDRAW_MS) drawnAt = now
    // another session's pane may have cleared some
    const stored = await $.store.get(K_SEEN).catch(() => undefined)
    if (stored && typeof stored === 'object') {
      const s = stored as Record<string, number>
      if (JSON.stringify(await read($, seen)) !== JSON.stringify(s)) await update($, seen, () => s)
    }
    // or read some
    const storedOpened = await $.store.get(K_OPENED).catch(() => undefined)
    if (storedOpened && typeof storedOpened === 'object') {
      const o = storedOpened as Record<string, number>
      if (JSON.stringify(await read($, opened)) !== JSON.stringify(o)) await update($, opened, () => o)
    }
  } finally {
    scanning = false
  }
}

async function openUrl($: EngineInterface, url: string, fail: string) {
  if (!(await openLink($, host, url))) $.ui.toast(fail)
}

async function markSeen($: EngineInterface, list: Session[]) {
  const next = { ...(await read($, seen)) }
  for (const s of list) next[s.appId] = Math.max(next[s.appId] ?? 0, s.ranAt)
  // keep it from growing forever
  const now = await $.clock.now()
  for (const [id, at] of Object.entries(next)) if (now - at > FINISHED_WINDOW_MS * 2) delete next[id]
  await update($, seen, () => next)
  if (!(await read($, demo))) await $.store.set(K_SEEN, next)
}

// Opening a session from the pane reads it, until it runs again.
async function markRead($: EngineInterface, s: Session) {
  const now = await $.clock.now()
  const next = { ...(await read($, opened)), [s.appId]: now }
  for (const [id, at] of Object.entries(next)) if (now - at > FINISHED_WINDOW_MS * 2) delete next[id]
  await update($, opened, () => next)
  if (!(await read($, demo))) await $.store.set(K_OPENED, next)
}

async function continueSession($: EngineInterface, s: Session) {
  if (isDemoId(s.appId)) {
    await markRead($, s)
    return void (await inDemo($, 'demo sessions open nothing'))
  }
  if (!isAppSessionId(s.appId)) return
  await markRead($, s)
  await openUrl($, `claude://code/continue?session=${s.appId}`, 'Could not open that session')
}

async function newSession($: EngineInterface, folder: string) {
  if (await inDemo($, 'no session was started')) return
  await openUrl($, `claude://code/new?folder=${encodeURIComponent(folder)}`, 'Could not start a session there')
}

// The system's folder picker. undefined when cancelled.
async function chooseFolder($: EngineInterface, prompt: string, start: string): Promise<string | undefined> {
  if (await inDemo($, 'the folder picker is off')) return undefined
  return pickFolder($, host, prompt, start)
}

async function pin($: EngineInterface, folder: string) {
  const pinned = await asStringList(await $.store.get(K_PINNED).catch(() => undefined))
  if (!pinned.includes(folder)) await $.store.set(K_PINNED, [folder, ...pinned])
  await update($, ui, u => ({ ...u, query: '', expanded: [folder, ...u.expanded.filter(p => p !== folder)] }))
  await refresh($)
}

async function addExisting($: EngineInterface) {
  const start = ((await $.store.get(K_PARENT).catch(() => undefined)) as string | undefined) ?? home
  const folder = await chooseFolder($, 'Choose a project folder', start)
  if (!folder) return
  await pin($, folder)
  $.ui.toast(`Added ${projectName(folder)}`)
}

// Where new folders go by default: the last place used, else where most projects live.
async function defaultParent($: EngineInterface): Promise<string> {
  const last = await $.store.get(K_PARENT).catch(() => undefined)
  if (typeof last === 'string' && last) return last
  const counts = new Map<string, number>()
  for (const p of (await read($, projects)).slice(0, 30)) counts.set(parentOf(p.path), (counts.get(parentOf(p.path)) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? home
}

async function createFolder($: EngineInterface, start: boolean) {
  const form = (await read($, ui)).form
  if (!form) return
  if (await inDemo($, 'no folder was created')) return
  const bad = validFolderName(form.name, isWindowsPath(form.parent))
  if (bad) return void $.ui.toast(bad)
  const folder = joinPath(form.parent, form.name.trim())
  if (await $.fs.exists(folder)) {
    $.ui.toast(`${form.name.trim()} already exists; added it as a project`)
  } else {
    if (!(await makeFolder($, folder))) return void $.ui.toast(`Could not create ${folder}`)
  }
  await $.store.set(K_PARENT, form.parent)
  await update($, ui, u => ({ ...u, form: null }))
  await pin($, folder)
  if (start) await newSession($, folder)
}

async function showMap($: EngineInterface, list: Project[]) {
  if (await inDemo($, 'for a demo map run node companion/server.mjs --demo --open')) return
  const said = await openMap($, host, list).catch(() => 'Could not open the map')
  if (!said.startsWith('Observatory map opened')) $.ui.toast(said)
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])

// Shows the pane, or hides it when it is showing. Answers what it did.
async function togglePane($: EngineInterface): Promise<string> {
  if ((await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) {
    await $.ui.close({ id: PANE })
    return 'Observatory closed.'
  }
  await refresh($)
  await $.ui.open({ id: PANE, title: TITLE, focus: true })
  return 'Observatory opened.'
}

// The mod was called project-hub; its store was a file of that name. The first start as
// Observatory copies what it kept (pinned folders, what was read) so nothing is lost.
async function migrateStore($: EngineInterface) {
  if ((await $.store.get(K_SINCE).catch(() => 0)) !== undefined) return
  const dir = `${home}/.claude/plugins/store`
  const old = (await $.fs.list(dir).catch(() => [])).find(f => f.name.startsWith('project-hub_') && f.name.endsWith('.json'))
  if (!old) return
  const text = await $.fs.read(`${dir}/${old.name}`).catch(() => undefined)
  if (typeof text !== 'string') return
  let kept: Record<string, unknown>
  try {
    kept = JSON.parse(text)
  } catch {
    return
  }
  for (const key of [K_PINNED, K_SEEN, K_OPENED, K_SINCE, K_PARENT]) if (kept[key] !== undefined) await $.store.set(key, kept[key] as never)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    host = await readHost($)
    home = host.home
    await migrateStore($).catch(() => {})
    await $.command.register({ name: 'observatory', description: 'Show or hide the Observatory pane; /observatory demo shows made-up projects' })
    await $.command.register({ name: 'map', description: 'Open the Observatory map: a live 3D window of every project and session' })
    // "Recent" starts out showing the last 24h, not everything ever
    const s = await $.store.get(K_SINCE).catch(() => undefined)
    if (typeof s === 'number') since = s
    else {
      since = (await $.clock.now()) - 24 * 60 * 60_000
      await $.store.set(K_SINCE, since)
    }
    await refresh($).catch(() => {})
    $.clock.every(REFRESH_MS, () => void refresh($).catch(() => {}))
    // A reload runs this again with the pane still open: opening it twice only logs a notice.
    const isOpen = await $.ui
      .panes()
      .then(list => list.some(p => p.id === PANE))
      .catch(() => false)
    if (!isOpen) void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  })

  on('command.run', { command: 'observatory' }, async ($, e) => {
    if (e.args.trim() !== 'demo') return { text: await togglePane($) }
    const isOn = !(await read($, demo))
    await update($, demo, () => isOn)
    drawnLook = '' // the next refresh redraws whichever list is now shown
    if (isOn) {
      // the seed's read sessions: in this session's state only, never the store
      const now = await $.clock.now()
      await update($, opened, o => ({ ...o, ...Object.fromEntries(demoReadIds(now).map(id => [id, now])) }))
    }
    await update($, ui, x => ({ ...x, query: '', expanded: [], showAll: [], form: null }))
    await refresh($)
    if (!(await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) await $.ui.open({ id: PANE, title: TITLE, focus: true })
    return { text: isOn ? 'Observatory demo on: made-up projects only. /observatory demo again to go back.' : 'Observatory demo off.' }
  })

  // A standing button above the message box: the pane's toggle, with what is waiting in it.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const all = await read($, projects)
    const now = await $.clock.now()
    const openedAt = await read($, opened)
    const unread = finishedOf(all, await read($, seen), await sinceOf($), now).filter(s => isUnread(s, openedAt)).length
    const running = runningOf(all).length
    const press = () => togglePane($).catch(() => $.ui.toast('Could not toggle Observatory'))
    if (e.surface === 'desktop') {
      const { Box, Text, Button, Svg } = $.ui.resolve(e) as Elements['desktop']
      return (
        <Box flexDirection="row">
          <Button key="toggle-pane" label="Show or hide Observatory" plain onPress={press}>
            <Box flexDirection="row" alignItems="center" gap="xs">
              <Svg source={logoTile(16)} alt="Observatory" width={16} height={16} />
              <Text size="footnote" weight="medium">
                Observatory
              </Text>
              {unread > 0 && (
                <Text size="caption" color="success" tabular>
                  {unread} unread
                </Text>
              )}
              {running > 0 && (
                <Text size="caption" color="claude" tabular>
                  {running} running
                </Text>
              )}
            </Box>
          </Button>
        </Box>
      )
    }
    const { Button, Text } = $.ui.resolve(e)
    return (
      <Button key="toggle-pane" label="Show or hide Observatory" plain onPress={press}>
        Observatory
        {unread > 0 ? <Text color="success"> · {unread} unread</Text> : ''}
        {running > 0 ? <Text color="claude"> · {running} running</Text> : ''}
      </Button>
    )
  })

  on('command.run', { command: 'map' }, async $ => {
    if (await read($, demo)) return { text: 'Demo mode: for a demo map run node companion/server.mjs --demo --open' }
    await refresh($).catch(() => {})
    return { text: await openMap($, host, await read($, projects)) }
  })

  // Each tool call pings this session's node on the map, if a map is open. Never waits.
  on('tool.call', ($, e, next) => {
    void pushEvent($, home, currentId, 'tool', String(e.tool)).catch(() => {})
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const all = await read($, projects)
    const u = await read($, ui)
    const now = await $.clock.now()
    const finished = finishedOf(all, await read($, seen), await sinceOf($), now)
    const running = runningOf(all)
    const openedAt = await read($, opened)

    // The desktop app draws the rich view; every other surface the plain tree below.
    if (e.surface === 'desktop') {
      const els = $.ui.resolve(e) as Elements['desktop']
      const matched = matchProjects(all, u.query)
      const searching = u.query.trim() !== ''
      const showAll = searching || u.showAll.includes('*')
      const view: View = {
        matched,
        shown: showAll ? matched : matched.slice(0, PROJECTS_SHOWN),
        hidden: showAll ? 0 : Math.max(0, matched.length - PROJECTS_SHOWN),
        finished,
        running,
        isUnread: s => isUnread(s, openedAt),
        ui: u,
        now,
        home,
        sessionsShown: SESSIONS_SHOWN,
        isOpen: (p, i) => u.expanded.includes(p.path) || (searching && i === 0),
      }
      if (e.props.placement === 'widget') return drawGlance(els, view)
      const setName = (v: string) => update($, ui, x => ({ ...x, form: x.form && { ...x.form, name: v } }))
      const actions: Actions = {
        setQuery: v => void update($, ui, x => ({ ...x, query: v })),
        submitQuery: v => {
          const top = matchProjects(all, v)[0]
          if (top) void update($, ui, x => ({ ...x, expanded: [top.path, ...x.expanded.filter(p => p !== top.path)] }))
        },
        addExisting: () => void addExisting($).catch(() => $.ui.toast('Could not add that folder')),
        openMap: () => showMap($, all),
        toggleForm: async () => {
          if (u.form) return update($, ui, x => ({ ...x, form: null }))
          const parent = await defaultParent($)
          return update($, ui, x => ({ ...x, form: { name: '', parent } }))
        },
        setFormName: v => void setName(v),
        submitForm: v =>
          void setName(v)
            .then(() => createFolder($, true))
            .catch(() => $.ui.toast('Could not create the folder')),
        changeParent: () =>
          void chooseFolder($, 'Where should the new folder go?', u.form?.parent ?? home).then(p =>
            p ? update($, ui, x => ({ ...x, form: x.form && { ...x.form, parent: p } })) : undefined,
          ),
        create: start => createFolder($, start),
        cancelForm: () => update($, ui, x => ({ ...x, form: null })),
        clearFinished: () => markSeen($, finished),
        open: s => continueSession($, s),
        dismiss: s => markSeen($, [s]),
        newSession: path => newSession($, path),
        toggleProject: path => update($, ui, x => ({ ...x, expanded: toggle(x.expanded, path) })),
        toggleMore: path => update($, ui, x => ({ ...x, showAll: toggle(x.showAll, path) })),
        showAllProjects: () => update($, ui, x => ({ ...x, showAll: toggle(x.showAll, '*') })),
      }
      return drawRich(els, view, actions)
    }

    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text bold>{TITLE}</Text>
          <Text dimColor>
            {finished.length} recent · {running.length} running
          </Text>
        </Box>
      )
    }

    const sessionRow = (prefix: string, s: Session, showProject: boolean, unread = false) => {
      const mark = s.status === 'running' ? '◐' : s.status === 'waiting' ? '◆' : s.isCurrent ? '●' : '○'
      const color = s.status === 'running' ? 'claude' : s.status === 'waiting' ? 'warning' : undefined
      const meta = [
        showProject ? projectName(s.project) : undefined,
        s.status === 'waiting' ? 'needs you' : s.status === 'running' ? 'running' : undefined,
        s.isCurrent ? 'this session' : undefined,
        ago(now - s.ranAt),
      ]
        .filter(Boolean)
        .join(' · ')
      if (s.isCurrent)
        return (
          <Text key={`${prefix}${s.appId}`}>
            <Text color={color}>{mark}</Text> {s.title} <Text dimColor>{meta}</Text>
          </Text>
        )
      return (
        <Button key={`${prefix}${s.appId}`} label={s.title} plain onPress={() => continueSession($, s)}>
          <Text color={color}>{mark}</Text> <Text bold={unread}>{s.title}</Text> <Text dimColor>{unread ? `unread · ${meta}` : meta}</Text>
        </Button>
      )
    }

    // ── header: add/create
    const header = (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Button key="add-folder" onPress={() => void addExisting($).catch(() => $.ui.toast('Could not add that folder'))}>
            Add folder…
          </Button>
          <Button
            key="new-folder"
            onPress={async () => {
              if (u.form) return update($, ui, x => ({ ...x, form: null }))
              const parent = await defaultParent($)
              await update($, ui, x => ({ ...x, form: { name: '', parent } }))
            }}
          >
            New folder…
          </Button>
          <Button key="open-map" onPress={() => showMap($, all)}>
            Map
          </Button>
        </Box>
        {u.form && (
          <Box key="form" flexDirection="column" gap={1} borderStyle="round" borderDimColor paddingX={1}>
            <Input
              key="new-name"
              label="Name"
              placeholder="my-project"
              value={u.form.name}
              autoFocus
              submitLabel="create"
              onInput={v => void update($, ui, x => ({ ...x, form: x.form && { ...x.form, name: v } }))}
              onSubmit={v => {
                void update($, ui, x => ({ ...x, form: x.form && { ...x.form, name: v } }))
                  .then(() => createFolder($, true))
                  .catch(() => $.ui.toast('Could not create the folder'))
              }}
            />
            <Button
              key="new-parent"
              plain
              dimColor
              label="Change location"
              onPress={() =>
                void chooseFolder($, 'Where should the new folder go?', u.form?.parent ?? home).then(p =>
                  p ? update($, ui, x => ({ ...x, form: x.form && { ...x.form, parent: p } })) : undefined,
                )
              }
            >
              in {folderLabel(u.form.parent, home)} <Text underline>change</Text>
            </Button>
            <Box flexDirection="row" gap={1}>
              <Button key="create-start" variant="primary" onPress={() => createFolder($, true)}>
                {'Create & start session'}
              </Button>
              <Button key="create-only" onPress={() => createFolder($, false)}>
                Create only
              </Button>
              <Button key="create-cancel" dimColor onPress={() => update($, ui, x => ({ ...x, form: null }))}>
                Cancel
              </Button>
            </Box>
          </Box>
        )}
      </Box>
    )

    // ── recent: what is running first, then what stopped
    const recent = running.length + finished.length
    const activity = (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text bold>Recent {recent > 0 ? `· ${recent}` : ''}</Text>
          {finished.length > 0 && (
            <Button key="clear-finished" plain dimColor onPress={() => markSeen($, finished)}>
              Clear
            </Button>
          )}
        </Box>
        {recent === 0 && <Text dimColor>No recent sessions.</Text>}
        {running.slice(0, 12).map(s => sessionRow('r-', s, true))}
        {finished.slice(0, Math.max(0, 12 - running.length)).map(s => (
          <Box key={`fr-${s.appId}`} flexDirection="row" gap={1}>
            {sessionRow('f-', s, true, isUnread(s, openedAt))}
            <Button key={`x-${s.appId}`} label="Remove from Recent" plain dimColor onPress={() => markSeen($, [s])}>
              ✕
            </Button>
          </Box>
        ))}
      </Box>
    )

    // ── projects
    const matched = matchProjects(all, u.query)
    const showAllProjects = u.query.trim() !== '' || u.showAll.includes('*')
    const shown = showAllProjects ? matched : matched.slice(0, PROJECTS_SHOWN)
    const isOpen = (p: Project, i: number) => u.expanded.includes(p.path) || (u.query.trim() !== '' && i === 0)

    const projectBlock = (p: Project, i: number) => {
      const open = isOpen(p, i)
      const runningHere = p.sessions.filter(s => s.status === 'running').length
      const more = u.showAll.includes(p.path)
      const list = more ? p.sessions : p.sessions.slice(0, SESSIONS_SHOWN)
      const meta = [p.parent, `${p.sessions.length} session${p.sessions.length === 1 ? '' : 's'}`, p.lastAt ? ago(now - p.lastAt) : 'new']
        .filter(Boolean)
        .join(' · ')
      return (
        <Box key={`proj-${p.path}`} flexDirection="column">
          <Button
            key={`p-${p.path}`}
            label={p.name}
            plain
            onPress={() => update($, ui, x => ({ ...x, expanded: toggle(x.expanded, p.path) }))}
          >
            {open ? '▾ ' : '▸ '}
            <Text bold={open}>{p.name}</Text> <Text dimColor>{meta}</Text>
            {runningHere > 0 ? <Text color="claude"> ◐ {runningHere}</Text> : ''}
          </Button>
          {open && (
            <Box flexDirection="column" paddingLeft={2}>
              <Button key={`n-${p.path}`} plain onPress={() => newSession($, p.path)}>
                <Text color="suggestion">+ New session</Text>
              </Button>
              {list.map(s => sessionRow(`s-${p.path}-`, s, false))}
              {p.sessions.length > SESSIONS_SHOWN && (
                <Button
                  key={`m-${p.path}`}
                  plain
                  dimColor
                  onPress={() => update($, ui, x => ({ ...x, showAll: toggle(x.showAll, p.path) }))}
                >
                  {more ? 'Show fewer' : `Show ${p.sessions.length - SESSIONS_SHOWN} more`}
                </Button>
              )}
            </Box>
          )}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        {header}
        {activity}
        <Box flexDirection="column">
          <Text bold>
            Projects · {matched.length}
            {u.query.trim() ? ` matching “${u.query.trim()}”` : ''}
          </Text>
        <Input
          key="search"
          placeholder="Find a project…"
          value={u.query}
          submitLabel="open"
          autoFocus
          onInput={v => void update($, ui, x => ({ ...x, query: v }))}
          onSubmit={v => {
            const top = matchProjects(all, v)[0]
            if (top) void update($, ui, x => ({ ...x, expanded: [top.path, ...x.expanded.filter(p => p !== top.path)] }))
          }}
        />
          {matched.length === 0 && <Text dimColor>No project matches. Use Add folder… to add one.</Text>}
          {shown.map(projectBlock)}
          {!showAllProjects && matched.length > PROJECTS_SHOWN && (
            <Button key="all-projects" plain dimColor onPress={() => update($, ui, x => ({ ...x, showAll: toggle(x.showAll, '*') }))}>
              Show all {matched.length} projects
            </Button>
          )}
        </Box>
      </Box>
    )
  })
}
