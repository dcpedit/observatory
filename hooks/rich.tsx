// The desktop app's drawing of the pane: cards, hover rows and animated status icons.
// The terminal and the other surfaces keep the plain tree in register.tsx.

import type { Elements } from 'claude-code'

import { ago, projectName, tildify } from './data'
import type { PaneUi, Project, Session } from '../types'

// ── icons ────────────────────────────────────────────────────────────────────────────
// Motion is CSS inside the SVG, behind `prefers-reduced-motion: no-preference`: with
// Reduce Motion on, every icon rests on its final frame. Theme keys do not reach inside
// an SVG, so these are mid-tones that read on both a light and a dark pane.

const TONE = { accent: '#d97757', warn: '#e0a030', ok: '#3fa873', info: '#5b8def', muted: '#8c8c8c' } as const
const MOVING = '@media (prefers-reduced-motion: no-preference)'

const svg = (size: number, body: string, css = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none">` +
  (css ? `<style>${css}</style>` : '') +
  body +
  '</svg>'

/** A turn in flight: an arc going round a faint track. */
export const spinner = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="5.5" stroke="${TONE.accent}" stroke-opacity=".22" stroke-width="2"/>` +
      `<circle class="a" cx="8" cy="8" r="5.5" stroke="${TONE.accent}" stroke-width="2" stroke-linecap="round" stroke-dasharray="11 100"/>`,
    `.a{transform-origin:8px 8px}${MOVING}{.a{animation:r .9s linear infinite}}@keyframes r{to{transform:rotate(360deg)}}`,
  )

/** Waiting on the person: a dot that sends out a ring. */
export const beacon = (size = 16) =>
  svg(
    size,
    `<circle class="p" cx="8" cy="8" r="3" stroke="${TONE.warn}" stroke-width="1.5" opacity="0"/>` +
      `<circle cx="8" cy="8" r="3" fill="${TONE.warn}"/>`,
    `.p{transform-origin:8px 8px}${MOVING}{.p{animation:p 1.6s ease-out infinite}}` +
      '@keyframes p{0%{transform:scale(1);opacity:.75}80%,100%{transform:scale(2.4);opacity:0}}',
  )

/** Finished and not opened since (unread): a check that draws itself once. */
export const check = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="7" fill="${TONE.ok}" fill-opacity=".16"/>` +
      `<path class="c" d="M4.8 8.3l2.2 2.2 4.3-4.6" stroke="${TONE.ok}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="10" stroke-dashoffset="0"/>`,
    `${MOVING}{.c{animation:d .45s .1s ease-out backwards}}@keyframes d{from{stroke-dashoffset:10}}`,
  )

/** A session at rest. */
export const idle = (size = 16) => svg(size, `<circle cx="8" cy="8" r="3" stroke="${TONE.muted}" stroke-opacity=".8" stroke-width="1.4"/>`)

/** The session this pane is in. */
export const here = (size = 16) =>
  svg(size, `<circle cx="8" cy="8" r="6" fill="${TONE.accent}" fill-opacity=".2"/><circle cx="8" cy="8" r="3" fill="${TONE.accent}"/>`)

/** A disclosure arrow; open, it turns down as it appears. */
export const chevron = (open: boolean, size = 16) =>
  svg(
    size,
    `<path class="v" d="M6 3.5 10.5 8 6 12.5" stroke="${TONE.muted}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    open
      ? `.v{transform-origin:8px 8px;transform:rotate(90deg)}${MOVING}{.v{animation:t .18s ease-out backwards}}@keyframes t{from{transform:rotate(0deg)}}`
      : '',
  )

export const plus = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="7" fill="${TONE.info}" fill-opacity=".16"/>` +
      `<path d="M8 4.8v6.4M4.8 8h6.4" stroke="${TONE.info}" stroke-width="1.6" stroke-linecap="round"/>`,
  )

const FOLDER = 'M1.8 4.6c0-.7.5-1.2 1.2-1.2h3l1.4 1.5H13c.7 0 1.2.5 1.2 1.2v5.6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z'

/** The Session Map: three nodes joined up. */
export const mapIcon = (size = 18) =>
  svg(
    size,
    `<path d="M4.2 11.2 8 4.6l3.9 5.2z" stroke="${TONE.muted}" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<circle cx="8" cy="4.6" r="1.9" fill="${TONE.accent}"/><circle cx="4.2" cy="11.2" r="1.6" fill="${TONE.muted}"/><circle cx="11.9" cy="9.8" r="1.6" fill="${TONE.muted}"/>`,
  )

/** Add a folder that already exists: an open folder. */
export const folderOpen = (size = 18) =>
  svg(
    size,
    `<path d="M1.8 11.6V4.6c0-.7.5-1.2 1.2-1.2h3l1.4 1.5H12c.7 0 1.2.5 1.2 1.2v.9" stroke="${TONE.muted}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M4.3 7h9.6c.6 0 1 .6.8 1.1l-1.2 3.9c-.2.5-.6.9-1.2.9H2.9c-.6 0-1-.6-.8-1.1L3.2 7.8c.1-.5.6-.8 1.1-.8z" stroke="${TONE.muted}" stroke-width="1.3" stroke-linejoin="round"/>`,
  )

/** Make a new folder: a folder with a plus. */
export const folderPlus = (size = 18) =>
  svg(
    size,
    `<path d="${FOLDER}" stroke="${TONE.muted}" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<path d="M8 7v3.6M6.2 8.8h3.6" stroke="${TONE.accent}" stroke-width="1.5" stroke-linecap="round"/>`,
  )

/** Three bars that rise and fall: something is running. */
export const equalizer = (size = 16) =>
  svg(
    size,
    [3, 7, 11].map((x, i) => `<rect class="b b${i}" x="${x}" y="3" width="2.2" height="10" rx="1.1" fill="${TONE.accent}"/>`).join(''),
    '.b{transform-origin:0 13px}.b0{transform:scaleY(.5)}.b2{transform:scaleY(.7)}' +
      `${MOVING}{.b{animation:e 1s ease-in-out infinite}.b1{animation-delay:-.33s}.b2{animation-delay:-.66s}}` +
      '@keyframes e{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}',
  )

function hueOf(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360
  return h
}

/** A project's tile: its first letter on a color that is always the same for that name. */
export function monogram(name: string, size = 26): string {
  const letter = (name.match(/[A-Za-z0-9]/)?.[0] ?? '#').toUpperCase()
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 26 26">` +
    `<rect width="26" height="26" rx="7" fill="hsl(${hueOf(name)} 52% 48%)"/>` +
    '<rect width="26" height="13" rx="7" fill="#fff" fill-opacity=".1"/>' +
    `<text x="13" y="17.6" text-anchor="middle" font-family="-apple-system,system-ui,Segoe UI,sans-serif" font-size="13" font-weight="600" fill="#fff">${letter}</text>` +
    '</svg>'
  )
}

// ── view ─────────────────────────────────────────────────────────────────────────────

// Neutral tints with alpha, so they sit on a light or a dark pane alike.
const CARD = '#8080800f'
const HOVER = '#80808026'
const HERE = '#d977571f'

export type View = {
  matched: Project[]
  shown: Project[]
  /** how many projects "Show all" would add; 0 hides it */
  hidden: number
  finished: Session[]
  running: Session[]
  /** ran since it was last opened from the pane */
  isUnread: (s: Session) => boolean
  ui: PaneUi
  now: number
  home: string
  sessionsShown: number
  isOpen: (p: Project, i: number) => boolean
}

export type Actions = {
  setQuery: (v: string) => void
  submitQuery: (v: string) => void
  addExisting: () => void
  /** opens the Session Map window */
  openMap: () => Promise<unknown>
  toggleForm: () => Promise<unknown>
  setFormName: (v: string) => void
  submitForm: (v: string) => void
  changeParent: () => void
  create: (start: boolean) => Promise<unknown>
  cancelForm: () => Promise<unknown>
  clearFinished: () => Promise<unknown>
  open: (s: Session) => Promise<unknown>
  /** takes a session off the Recent list until it runs again */
  dismiss: (s: Session) => Promise<unknown>
  newSession: (path: string) => Promise<unknown>
  toggleProject: (path: string) => Promise<unknown>
  toggleMore: (path: string) => Promise<unknown>
  showAllProjects: () => Promise<unknown>
}

/** The minimized pane: what is going on, at a glance. */
export function drawGlance(els: Elements['desktop'], v: View) {
  const { Box, Text, Svg } = els
  const waiting = v.finished.filter(s => s.status === 'waiting').length
  const mark = v.running.length > 0 ? spinner() : waiting > 0 ? beacon() : v.finished.length > 0 ? check() : idle()
  return (
    <Box flexDirection="row" alignItems="center" gap="sm">
      <Svg source={mark} alt="status" width={16} height={16} />
      <Box flexDirection="column">
        <Text weight="semibold">Projects</Text>
        <Text size="caption" dimColor tabular>
          {v.finished.length} recent · {v.running.length} running
        </Text>
      </Box>
    </Box>
  )
}

export function drawRich(els: Elements['desktop'], v: View, act: Actions) {
  const { Box, Text, Button, Input, Svg } = els
  const u = v.ui
  const searching = u.query.trim() !== ''
  const icon = (source: string, alt: string, size = 16) => <Svg source={source} alt={alt} width={size} height={size} />

  const sectionTitle = (title: string, count: number | undefined, lead?: string) => (
    <Box flexDirection="row" alignItems="center" gap="xs">
      {lead ? icon(lead, title, 14) : ''}
      <Text size="footnote" weight="semibold">
        {title}
        {count === undefined ? '' : ` · ${count}`}
      </Text>
    </Box>
  )

  const chip = (source: string, text: string, color: string) => (
    <Box flexDirection="row" alignItems="center" gap="xs">
      {icon(source, text, 12)}
      <Text size="caption" color={color} tabular>
        {text}
      </Text>
    </Box>
  )

  // An icon alone is a guess, so each says what it does under the pointer.
  const iconButton = (key: string, label: string, source: string, active: boolean, onPress: () => unknown) => (
    <Box key={`ib-${key}`} position="relative" flexDirection="column" backgroundColor={active ? HERE : undefined} hover={{ backgroundColor: HOVER }}>
      <Button key={key} label={label} plain onPress={async () => onPress()}>
        <Box paddingX="xs" paddingY="xs">
          {icon(source, label, 18)}
        </Box>
      </Button>
      <Box position="absolute" top={2.4} right={0} display="none" hover={{ display: 'flex' }} backgroundColor="#262626" paddingX="sm">
        <Text size="caption" color="#ffffff" wrap="clip">
          {label}
        </Text>
      </Box>
    </Box>
  )

  // ── one session: status icon, title over a quiet second line, age at the right
  const sessionRow = (prefix: string, s: Session, showProject: boolean, isNew: boolean, canDismiss = false) => {
    const key = `${prefix}${s.appId}`
    const mark = s.status === 'running' ? spinner() : s.status === 'waiting' ? beacon() : s.isCurrent ? here() : isNew ? check() : idle()
    const state = s.status === 'waiting' ? 'Needs you' : s.status === 'running' ? 'Running' : s.isCurrent ? 'This session' : undefined
    const stateColor = s.status === 'waiting' ? 'warning' : s.status === 'running' || s.isCurrent ? 'claude' : undefined
    const where = showProject ? projectName(s.project) : undefined
    const card = (
      <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
        {icon(mark, s.status, 16)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text wrap="truncate-end" weight={isNew ? 'semibold' : s.status !== 'done' ? 'medium' : 'regular'} dimColor={canDismiss && !isNew && !s.isCurrent}>
            {s.title}
          </Text>
          {(state || where) && (
            <Text size="caption" dimColor={!state} wrap="truncate-end">
              {state ? <Text color={stateColor}>{state}</Text> : ''}
              {state && where ? <Text dimColor> · </Text> : ''}
              {where ? <Text dimColor>{where}</Text> : ''}
            </Text>
          )}
        </Box>
        <Text size="caption" dimColor tabular>
          {ago(v.now - s.ranAt)}
        </Text>
      </Box>
    )
    // the session the pane is in is highlighted and opens nothing: you are already there
    return (
      <Box
        key={`row-${key}`}
        flexDirection="row"
        alignItems="center"
        backgroundColor={s.isCurrent ? HERE : undefined}
        hover={s.isCurrent ? undefined : { backgroundColor: HOVER }}
      >
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          {s.isCurrent ? (
            card
          ) : (
            <Button key={key} label={s.title} plain onPress={() => act.open(s)}>
              {card}
            </Button>
          )}
        </Box>
        {canDismiss && (
          <Box paddingRight="xs">
            <Button key={`x-${s.appId}`} label="Remove from Recent" plain dimColor onPress={() => act.dismiss(s)}>
              ✕
            </Button>
          </Box>
        )}
      </Box>
    )
  }

  // ── header: title, live counts, search, add/create
  const waiting = v.finished.filter(s => s.status === 'waiting').length
  const header = (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row" alignItems="center" justifyContent="space-between">
        <Text size="heading" weight="semibold">
          Projects
        </Text>
        <Box flexDirection="row" alignItems="center" gap="md">
          {v.running.length > 0 && chip(spinner(12), `${v.running.length} running`, 'claude')}
          {waiting > 0 && chip(beacon(12), `${waiting} waiting`, 'warning')}
          <Box flexDirection="row" alignItems="center" gap="xs">
            {iconButton('open-map', 'Open the Session Map', mapIcon(), false, act.openMap)}
            {iconButton('add-folder', 'Add an existing folder', folderOpen(), false, act.addExisting)}
            {iconButton('new-folder', 'Create a new folder', folderPlus(), u.form !== null, act.toggleForm)}
          </Box>
        </Box>
      </Box>
      <Input
        key="search"
        placeholder="Find a project…"
        value={u.query}
        submitLabel="↵"
        onInput={act.setQuery}
        onSubmit={act.submitQuery}
      />
      {u.form && (
        <Box key="form" flexDirection="column" gap="sm" borderStyle="round" borderColor="claude" backgroundColor={CARD} paddingX="md" paddingY="sm">
          <Text size="footnote" weight="semibold">
            New project folder
          </Text>
          <Input
            key="new-name"
            label="Name"
            placeholder="my-project"
            value={u.form.name}
            autoFocus
            submitLabel="create"
            onInput={act.setFormName}
            onSubmit={act.submitForm}
          />
          <Button key="new-parent" plain dimColor label="Change location" onPress={act.changeParent}>
            in <Text mono>{tildify(u.form.parent, v.home)}/</Text> <Text underline>change</Text>
          </Button>
          <Box flexDirection="row" gap="sm">
            <Button key="create-start" variant="primary" onPress={() => act.create(true)}>
              {'Create & start session'}
            </Button>
            <Button key="create-only" onPress={() => act.create(false)}>
              Create only
            </Button>
            <Button key="create-cancel" dimColor onPress={act.cancelForm}>
              Cancel
            </Button>
          </Box>
        </Box>
      )}
    </Box>
  )

  // ── recent + running, always on top
  const unread = v.finished.filter(v.isUnread).length
  const activity = (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="column" borderStyle="round" borderDimColor backgroundColor={CARD} paddingY="xs">
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" paddingX="sm">
          <Box flexDirection="row" alignItems="center" gap="sm">
            {sectionTitle('Recent', v.finished.length > 0 ? v.finished.length : undefined)}
            {unread > 0 && (
              <Text size="caption" color="success" tabular>
                {unread} unread
              </Text>
            )}
          </Box>
          {v.finished.length > 0 && (
            <Button key="clear-finished" plain dimColor onPress={act.clearFinished}>
              Clear
            </Button>
          )}
        </Box>
        {v.finished.length === 0 && (
          <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
            {icon(idle(), 'nothing recent', 16)}
            <Text dimColor>No recent sessions.</Text>
          </Box>
        )}
        {v.finished.slice(0, 12).map(s => sessionRow('f-', s, true, v.isUnread(s), true))}
      </Box>
      {v.running.length > 0 && (
        <Box flexDirection="column" borderStyle="round" borderDimColor backgroundColor={CARD} paddingY="xs">
          <Box flexDirection="row" paddingX="sm">
            {sectionTitle('Running', v.running.length, equalizer(14))}
          </Box>
          {v.running.map(s => sessionRow('r-', s, true, false))}
        </Box>
      )}
    </Box>
  )

  // ── projects
  const projectBlock = (p: Project, i: number) => {
    const open = v.isOpen(p, i)
    const runningHere = p.sessions.filter(s => s.status === 'running').length
    const waitingHere = p.sessions.filter(s => s.status === 'waiting').length
    const more = u.showAll.includes(p.path)
    const list = more ? p.sessions : p.sessions.slice(0, v.sessionsShown)
    const meta = [p.parent, `${p.sessions.length} session${p.sessions.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
    const head = (
      <Box key={`head-${p.path}`} flexDirection="column" hover={{ backgroundColor: HOVER }}>
        <Button key={`p-${p.path}`} label={p.name} plain onPress={() => act.toggleProject(p.path)}>
          <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
            {icon(monogram(p.name), 'project', 26)}
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Text wrap="truncate-end" weight="medium">
                {p.name}
              </Text>
              <Text size="caption" dimColor wrap="truncate-end">
                {meta}
              </Text>
            </Box>
            {runningHere > 0 ? icon(spinner(14), `${runningHere} running`, 14) : ''}
            {runningHere === 0 && waitingHere > 0 ? icon(beacon(14), `${waitingHere} waiting`, 14) : ''}
            <Text size="caption" dimColor tabular>
              {p.lastAt ? ago(v.now - p.lastAt) : 'new'}
            </Text>
            {icon(chevron(open, 14), open ? 'open' : 'closed', 14)}
          </Box>
        </Button>
      </Box>
    )
    if (!open) return head
    return (
      // no border here: one would push the row in and down as it opens
      <Box key={`proj-${p.path}`} flexDirection="column" backgroundColor={CARD} paddingBottom="xs">
        {head}
        <Box flexDirection="column" paddingLeft="md">
          <Box key={`new-${p.path}`} flexDirection="column" hover={{ backgroundColor: HOVER }}>
            <Button key={`n-${p.path}`} label="New session" plain onPress={() => act.newSession(p.path)}>
              <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
                {icon(plus(), 'new', 16)}
                <Text color="suggestion" weight="medium">
                  New session
                </Text>
              </Box>
            </Button>
          </Box>
          {list.map(s => sessionRow(`s-${p.path}-`, s, false, false))}
          {p.sessions.length > v.sessionsShown && (
            <Box flexDirection="row" paddingX="sm">
              <Button key={`m-${p.path}`} plain dimColor onPress={() => act.toggleMore(p.path)}>
                {more ? 'Show fewer' : `Show ${p.sessions.length - v.sessionsShown} more`}
              </Button>
            </Box>
          )}
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap="md">
      {header}
      {activity}
      <Box flexDirection="column" gap="xs">
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" paddingX="sm">
          {sectionTitle('Projects', v.matched.length)}
          {searching && (
            <Text size="caption" dimColor wrap="truncate-end">
              matching “{u.query.trim()}”
            </Text>
          )}
        </Box>
        {v.matched.length === 0 && (
          <Box paddingX="sm">
            <Text dimColor>No project matches. Use Add folder… to add one.</Text>
          </Box>
        )}
        {v.shown.map(projectBlock)}
        {v.hidden > 0 && (
          <Box flexDirection="row" paddingX="sm">
            <Button key="all-projects" plain dimColor onPress={act.showAllProjects}>
              Show all {v.matched.length} projects
            </Button>
          </Box>
        )}
      </Box>
    </Box>
  )
}
