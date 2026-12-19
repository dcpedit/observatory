// The desktop app's drawing of the pane, in the Observatory map's console style: a night
// ground, mono type, numbered panels and status tabs. The terminal and the other surfaces
// keep the plain tree in register.tsx.

import type { Elements, RenderChildren } from 'claude-code'

import { ago, folderLabel, projectName } from './data'
import { logo } from './logo'
import type { PaneUi, Project, Session } from '../types'

// ── palette: the map's own (companion/space.html :root) ─────────────────────────────

export const C = {
  bg: '#040a16',
  panel: '#07111f',
  head: '#0f2136',
  line: '#24405c',
  ink: '#dbe8ff',
  bright: '#ecf6ff',
  dim: '#9aafcd',
  faint: '#758eae',
  ice: '#83d7ff',
  lilac: '#acbaff',
  run: '#4df0c0',
  wait: '#ffc457',
  done: '#8fa3d0',
  zero: '#829ab8',
  zeroInk: '#a6bbd4',
  well: '#233951',
} as const

const HOVER = '#83d7ff1a'
const HERE = '#4df0c014'
const MONO = 'ui-monospace,SF Mono,Menlo,monospace'
const MOVING = '@media (prefers-reduced-motion: no-preference)'

// ── icons ────────────────────────────────────────────────────────────────────────────
// Motion is CSS inside the SVG, behind `prefers-reduced-motion: no-preference`: with
// Reduce Motion on, every icon rests on its final frame.

const svg = (size: number, body: string, css = '', w = size, h = size, box = '0 0 16 16') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}" fill="none">` +
  (css ? `<style>${css}</style>` : '') +
  body +
  '</svg>'

/** A turn in flight: a green arc going round a faint track. */
export const spinner = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="5.5" stroke="${C.run}" stroke-opacity=".22" stroke-width="1.8"/>` +
      `<circle class="a" cx="8" cy="8" r="5.5" stroke="${C.run}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="11 100"/>` +
      `<circle cx="8" cy="8" r="1.6" fill="${C.run}"/>`,
    `.a{transform-origin:8px 8px}${MOVING}{.a{animation:r .9s linear infinite}}@keyframes r{to{transform:rotate(360deg)}}`,
  )

/** Waiting on the person: an amber dot that sends out a ring. */
export const beacon = (size = 16) =>
  svg(
    size,
    `<circle class="p" cx="8" cy="8" r="3" stroke="${C.wait}" stroke-width="1.5" opacity="0"/>` + `<circle cx="8" cy="8" r="3" fill="${C.wait}"/>`,
    `.p{transform-origin:8px 8px}${MOVING}{.p{animation:p 1.6s ease-out infinite}}` +
      '@keyframes p{0%{transform:scale(1);opacity:.75}80%,100%{transform:scale(2.4);opacity:0}}',
  )

/** Finished and not opened since (unread): a check that draws itself once. */
export const check = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="6.5" stroke="${C.ice}" stroke-opacity=".45"/>` +
      `<path class="c" d="M5 8.3l2 2 4-4.3" stroke="${C.ice}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="10" stroke-dashoffset="0"/>`,
    `${MOVING}{.c{animation:d .45s .1s ease-out backwards}}@keyframes d{from{stroke-dashoffset:10}}`,
  )

/** A session at rest. */
export const idle = (size = 16) => svg(size, `<circle cx="8" cy="8" r="2.6" stroke="${C.faint}" stroke-width="1.3"/>`)

/** The session this pane is in: the map's gunsight reticle. */
export const here = (size = 16) =>
  svg(
    size,
    `<circle cx="8" cy="8" r="5" stroke="${C.ice}" stroke-width="1.2"/>` +
      `<path d="M8 1v3M8 12v3M1 8h3M12 8h3" stroke="${C.ice}" stroke-width="1.2"/>` +
      `<circle cx="8" cy="8" r="1.7" fill="${C.ice}"/>`,
  )

/** A disclosure arrow; open, it turns down as it appears. */
export const chevron = (open: boolean, size = 16) =>
  svg(
    size,
    `<path class="v" d="M6 4 10 8 6 12" stroke="${C.faint}" stroke-width="1.5" stroke-linecap="square"/>`,
    open
      ? `.v{transform-origin:8px 8px;transform:rotate(90deg)}${MOVING}{.v{animation:t .18s ease-out backwards}}@keyframes t{from{transform:rotate(0deg)}}`
      : '',
  )

export const plus = (size = 16) =>
  svg(size, `<rect x="2.5" y="2.5" width="11" height="11" stroke="${C.run}" stroke-opacity=".5"/><path d="M8 5v6M5 8h6" stroke="${C.run}" stroke-width="1.5"/>`)

const FOLDER = 'M1.8 4.6c0-.7.5-1.2 1.2-1.2h3l1.4 1.5H13c.7 0 1.2.5 1.2 1.2v5.6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z'

/** The map: the Observatory mark. */
export const mapIcon = (size = 18) => logo(size, C.ice)

/** Add a folder that already exists: an open folder. */
export const folderOpen = (size = 18, tone: string = C.ice) =>
  svg(
    size,
    `<path d="M1.8 11.6V4.6c0-.7.5-1.2 1.2-1.2h3l1.4 1.5H12c.7 0 1.2.5 1.2 1.2v.9" stroke="${tone}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M4.3 7h9.6c.6 0 1 .6.8 1.1l-1.2 3.9c-.2.5-.6.9-1.2.9H2.9c-.6 0-1-.6-.8-1.1L3.2 7.8c.1-.5.6-.8 1.1-.8z" stroke="${tone}" stroke-width="1.3" stroke-linejoin="round"/>`,
  )

/** Make a new folder: a folder with a plus. */
export const folderPlus = (size = 18) =>
  svg(
    size,
    `<path d="${FOLDER}" stroke="${C.ice}" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<path d="M8 7v3.6M6.2 8.8h3.6" stroke="${C.run}" stroke-width="1.5" stroke-linecap="round"/>`,
  )

/** Three bars that rise and fall: something is running. */
export const equalizer = (size = 16) =>
  svg(
    size,
    [3, 7, 11].map((x, i) => `<rect class="b b${i}" x="${x}" y="3" width="2.2" height="10" fill="${C.run}"/>`).join(''),
    '.b{transform-origin:0 13px}.b0{transform:scaleY(.5)}.b2{transform:scaleY(.7)}' +
      `${MOVING}{.b{animation:e 1s ease-in-out infinite}.b1{animation-delay:-.33s}.b2{animation-delay:-.66s}}` +
      '@keyframes e{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}',
  )

// ── console furniture, drawn as the map draws it ────────────────────────────────────

/** A panel's number tag: "01" on a slanted block of the accent color. */
const tag = (n: string, accent: string) =>
  svg(
    0,
    `<path d="M0 0H34L28 22H0Z" fill="${accent}"/>` +
      `<text x="9" y="15" font-family="${MONO}" font-size="10" font-weight="700" fill="#061423">${n}</text>`,
    '',
    34,
    22,
    '0 0 34 22',
  )

/** The hatch at a panel header's right end. */
const hatch = () =>
  svg(
    0,
    [0, 5, 10, 15, 20].map(x => `<path d="M${x + 2} 8 L${x + 5} 0" stroke="#6386a6" stroke-width="2"/>`).join(''),
    '',
    26,
    8,
    '0 0 26 8',
  )

/** A tab's glowing edge. */
const edge = (color: string, glow: boolean) =>
  svg(
    0,
    (glow ? `<rect x="0" y="0" width="6" height="30" fill="${color}" opacity=".18"/>` : '') + `<rect x="0" y="0" width="2" height="30" fill="${color}"/>`,
    '',
    6,
    30,
    '0 0 6 30',
  )

/** A segmented meter, as the map's galaxy list shows a project's sessions. */
const meter = (fill: number, segments = 14) => {
  const lit = Math.max(fill > 0 ? 1 : 0, Math.round(fill * segments))
  let body = ''
  for (let i = 0; i < segments; i++) body += `<rect x="${i * 4}" y="0" width="3" height="6" fill="${i < lit ? C.ice : C.well}"/>`
  return svg(0, body, '', segments * 4 - 1, 6, `0 0 ${segments * 4 - 1} 6`)
}

function hueOf(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360
  return h
}

/** A project's galaxy: a dot of the color the map gives that name, with a soft glow. */
export function monogram(name: string, size = 14): string {
  const hue = hueOf(name)
  return svg(
    size,
    `<circle cx="8" cy="8" r="6.5" fill="hsl(${hue} 80% 70%)" fill-opacity=".16"/>` + `<circle cx="8" cy="8" r="3.4" fill="hsl(${hue} 80% 72%)"/>`,
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')

// ── view ─────────────────────────────────────────────────────────────────────────────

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
  /** opens the Observatory map window */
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
    <Box flexDirection="row" alignItems="center" gap="sm" backgroundColor={C.bg} paddingX="sm" paddingY="xs">
      <Svg source={logo(18, C.ice)} alt="Observatory" width={18} height={18} />
      <Box flexDirection="column" flexGrow={1}>
        <Text weight="semibold" mono color={C.bright}>
          OBSERVATORY
        </Text>
        <Text size="caption" mono tabular color={C.dim}>
          {v.finished.length} recent · {v.running.length} running
        </Text>
      </Box>
      <Svg source={mark} alt="status" width={16} height={16} />
    </Box>
  )
}

export function drawRich(els: Elements['desktop'], v: View, act: Actions) {
  const { Box, Text, Button, Input, Svg } = els
  const u = v.ui
  const searching = u.query.trim() !== ''
  const icon = (source: string, alt: string, size = 16) => <Svg source={source} alt={alt} width={size} height={size} />

  // An icon alone is a guess, so each says what it does under the pointer.
  const iconButton = (key: string, label: string, source: string, active: boolean, onPress: () => unknown) => (
    <Box key={`ib-${key}`} position="relative" flexDirection="column" backgroundColor={active ? HOVER : undefined} hover={{ backgroundColor: HOVER }}>
      <Button key={key} label={label} plain onPress={async () => onPress()}>
        <Box paddingX="xs" paddingY="xs">
          {icon(source, label, 16)}
        </Box>
      </Button>
      <Box position="absolute" top={2.4} right={0} display="none" hover={{ display: 'flex' }} backgroundColor={C.head} borderStyle="single" borderColor={C.line} paddingX="sm">
        <Text size="caption" mono color={C.ice} wrap="clip">
          {label}
        </Text>
      </Box>
    </Box>
  )

  // A console button: mono caps in a thin frame of its color.
  const consoleButton = (key: string, label: string, color: string, onPress: () => unknown, fill = false) => (
    <Box key={`cb-${key}`} flexDirection="column" borderStyle="single" borderColor={color} backgroundColor={fill ? `${color}1a` : undefined} hover={{ backgroundColor: `${color}2e` }}>
      <Button key={key} label={label} plain onPress={async () => onPress()}>
        <Box paddingX="sm">
          <Text size="caption" mono weight="semibold" color={color}>
            {label.toUpperCase()}
          </Text>
        </Box>
      </Button>
    </Box>
  )

  // A numbered panel, as the map's ACTIVITY and GALAXIES panels.
  const panel = (key: string, n: string, title: string, note: string, accent: string, right: RenderChildren, body: RenderChildren) => (
    <Box key={key} flexDirection="column" borderStyle="single" borderColor={C.line} backgroundColor={C.panel}>
      <Box flexDirection="row" alignItems="center" gap="sm" backgroundColor={C.head} paddingRight="sm">
        <Svg source={tag(n, accent)} alt={n} width={34} height={22} />
        <Box flexShrink={0}>
          <Text size="caption" mono weight="bold" color={C.bright}>
            {title}
          </Text>
        </Box>
        <Box flexDirection="row" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text size="caption" mono color={C.dim} wrap="truncate-end">
            {note}
          </Text>
        </Box>
        {right}
        <Svg source={hatch()} alt="" width={26} height={8} />
      </Box>
      {body}
    </Box>
  )

  // ── one session: status mark, title over a quiet second line, age at the right
  const sessionRow = (prefix: string, s: Session, showProject: boolean, isNew: boolean, canDismiss = false) => {
    const key = `${prefix}${s.appId}`
    const mark = s.status === 'running' ? spinner() : s.status === 'waiting' ? beacon() : s.isCurrent ? here() : isNew ? check() : idle()
    const state = s.status === 'waiting' ? 'needs you' : s.status === 'running' ? 'running' : s.isCurrent ? 'you are here' : isNew ? 'unread' : undefined
    const stateColor = s.status === 'waiting' ? C.wait : s.status === 'running' ? C.run : C.ice
    const where = showProject ? projectName(s.project) : undefined
    const quiet = canDismiss && !isNew && !s.isCurrent && s.status === 'done'
    const card = (
      <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
        {icon(mark, s.status, 14)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text size="footnote" wrap="truncate-end" weight={isNew || s.status !== 'done' ? 'semibold' : 'regular'} color={quiet ? C.dim : C.ink}>
            {s.title}
          </Text>
          {(state || where) && (
            <Text size="caption" mono wrap="truncate-end">
              {where ? <Text color={C.faint}>{where}</Text> : ''}
              {state && where ? <Text color={C.faint}> · </Text> : ''}
              {state ? <Text color={stateColor}>{state}</Text> : ''}
            </Text>
          )}
        </Box>
        <Text size="caption" mono tabular color={C.faint}>
          {ago(v.now - s.ranAt)}
        </Text>
      </Box>
    )
    // the session the pane is in is marked and opens nothing: you are already there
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
          <Box paddingRight="sm">
            <Button key={`x-${s.appId}`} label="Remove from Recent" plain onPress={() => act.dismiss(s)}>
              <Text size="caption" mono color={C.faint}>
                ✕
              </Text>
            </Button>
          </Box>
        )}
      </Box>
    )
  }

  // ── top bar: the mark, the name, the tools
  const waiting = v.finished.filter(s => s.status === 'waiting').length
  const sessions = v.matched.reduce((n, p) => n + p.sessions.length, 0)
  const topBar = (
    <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs" backgroundColor="#030813" borderStyle="single" borderColor={C.line}>
      {icon(logo(18, C.ice), 'Observatory', 18)}
      <Text mono weight="bold" color={C.bright} wrap="clip">
        OBSERVATORY
      </Text>
      <Box flexGrow={1} />
      <Box flexDirection="row" alignItems="center" gap="xs">
        {iconButton('open-map', 'Open the Observatory map', mapIcon(16), false, act.openMap)}
        {iconButton('add-folder', 'Add an existing folder', folderOpen(), false, act.addExisting)}
        {iconButton('new-folder', 'Create a new folder', folderPlus(), u.form !== null, act.toggleForm)}
      </Box>
    </Box>
  )

  // ── the map's status tabs: a glowing edge, a caption and a big number
  const statTab = (key: string, label: string, n: number, color: string, alert: boolean) => {
    const zero = n === 0
    const tone = zero ? C.zero : color
    return (
      <Box key={key} flexDirection="row" alignItems="center" gap="sm" flexGrow={1} minWidth={9} paddingY="xs" backgroundColor={zero ? undefined : `${color}0f`}>
        <Svg source={edge(tone, !zero)} alt="" width={6} height={30} />
        <Box flexDirection="column">
          <Text size="caption" mono weight="semibold" color={tone} wrap="clip">
            {label}
          </Text>
          <Text size="heading" mono tabular color={zero ? C.zeroInk : alert ? color : C.bright}>
            {pad2(n)}
          </Text>
        </Box>
      </Box>
    )
  }
  const tabs = (
    <Box flexDirection="row" flexWrap="wrap" rowGap="xs" columnGap="xs" paddingX="xs">
      {statTab('t-run', 'RUNNING', v.running.length, C.run, true)}
      {statTab('t-wait', 'NEEDS YOU', waiting, C.wait, true)}
      {statTab('t-proj', 'PROJECTS', v.matched.length, C.ice, false)}
      {statTab('t-sess', 'SESSIONS', sessions, C.ice, false)}
    </Box>
  )

  // ── the new folder form
  const form = u.form && (
    <Box key="form" flexDirection="column" gap="sm" borderStyle="single" borderColor={C.run} backgroundColor={C.panel} paddingX="md" paddingY="sm">
      <Text size="caption" mono weight="bold" color={C.run}>
        {'> NEW PROJECT FOLDER'}
      </Text>
      <Box paddingX="xs" backgroundColor={C.ink} borderStyle="single" borderColor={C.run}>
        <Input key="new-name" label="Name" placeholder="my-project" value={u.form.name} autoFocus submitLabel="create" onInput={act.setFormName} onSubmit={act.submitForm} />
      </Box>
      <Button key="new-parent" plain label="Change location" onPress={act.changeParent}>
        <Text size="caption" mono color={C.dim}>
          in <Text color={C.ink}>{folderLabel(u.form.parent, v.home)}</Text> <Text underline color={C.ice}>change</Text>
        </Text>
      </Button>
      <Box flexDirection="row" gap="sm" flexWrap="wrap">
        {consoleButton('create-start', 'Create & start session', C.run, () => act.create(true), true)}
        {consoleButton('create-only', 'Create only', C.ice, () => act.create(false))}
        {consoleButton('create-cancel', 'Cancel', C.faint, act.cancelForm)}
      </Box>
    </Box>
  )

  // ── 01 recent: what is running first, then what stopped
  const recent = v.running.length + v.finished.length
  const unread = v.finished.filter(v.isUnread).length
  const activity = panel(
    'recent',
    '01',
    'RECENT',
    unread > 0 ? `# ${unread} unread` : '# running first',
    C.ice,
    <Box flexDirection="row" alignItems="center" gap="sm">
      {v.running.length > 0 ? icon(equalizer(12), 'running', 12) : ''}
      {v.finished.length > 0 && (
        <Button key="clear-finished" plain label="Clear" onPress={act.clearFinished}>
          <Text size="caption" mono color={C.faint}>
            CLEAR
          </Text>
        </Button>
      )}
    </Box>,
    <Box flexDirection="column" paddingY="xs">
      {recent === 0 && (
        <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
          {icon(idle(), 'nothing recent', 14)}
          <Text size="caption" mono color={C.faint}>
            no recent sessions
          </Text>
        </Box>
      )}
      {v.running.slice(0, 12).map(s => sessionRow('r-', s, true, false))}
      {v.finished.slice(0, Math.max(0, 12 - v.running.length)).map(s => sessionRow('f-', s, true, v.isUnread(s), true))}
    </Box>,
  )

  // ── 02 projects, as the map's galaxy list
  const most = Math.max(1, ...v.shown.map(p => p.sessions.length))
  const projectBlock = (p: Project, i: number) => {
    const open = v.isOpen(p, i)
    const runningHere = p.sessions.filter(s => s.status === 'running').length
    const waitingHere = p.sessions.filter(s => s.status === 'waiting').length
    const more = u.showAll.includes(p.path)
    const list = more ? p.sessions : p.sessions.slice(0, v.sessionsShown)
    const count = `${p.sessions.length} session${p.sessions.length === 1 ? '' : 's'}`
    const head = (
      <Box key={`head-${p.path}`} flexDirection="column" hover={{ backgroundColor: HOVER }}>
        <Button key={`p-${p.path}`} label={p.name} plain onPress={() => act.toggleProject(p.path)}>
          <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
            {icon(monogram(p.name), 'project', 14)}
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Text size="footnote" mono weight="semibold" wrap="truncate-end" color={open ? C.bright : C.ink}>
                {p.name}
              </Text>
              <Text size="caption" mono wrap="truncate-end">
                <Text color={C.faint}>{count}</Text>
                {runningHere > 0 ? <Text color={C.run}> · {runningHere} running</Text> : ''}
                {waitingHere > 0 ? <Text color={C.wait}> · {waitingHere} needs you</Text> : ''}
              </Text>
            </Box>
            <Svg source={meter(p.sessions.length / most)} alt={count} width={55} height={6} />
            {/* A fixed column for the age, so "4m" and "30d" leave every meter starting at the same place. */}
            <Box flexDirection="row" justifyContent="flex-end" width={4} flexShrink={0}>
              <Text size="caption" mono tabular color={C.faint}>
                {p.lastAt ? ago(v.now - p.lastAt) : 'new'}
              </Text>
            </Box>
            {icon(chevron(open, 12), open ? 'open' : 'closed', 12)}
          </Box>
        </Button>
      </Box>
    )
    if (!open) return head
    return (
      // no border here: one would push the row in and down as it opens
      <Box key={`proj-${p.path}`} flexDirection="column" backgroundColor="#0a1828" paddingBottom="xs">
        {head}
        <Box flexDirection="column" paddingLeft="md">
          <Box key={`new-${p.path}`} flexDirection="column" hover={{ backgroundColor: `${C.run}1a` }}>
            <Button key={`n-${p.path}`} label="New session" plain onPress={() => act.newSession(p.path)}>
              <Box flexDirection="row" alignItems="center" gap="sm" paddingX="sm" paddingY="xs">
                {icon(plus(), 'new', 14)}
                <Text size="caption" mono weight="semibold" color={C.run}>
                  NEW SESSION +
                </Text>
              </Box>
            </Button>
          </Box>
          {list.map(s => sessionRow(`s-${p.path}-`, s, false, false))}
          {p.sessions.length > v.sessionsShown && (
            <Box flexDirection="row" paddingX="sm">
              <Button key={`m-${p.path}`} plain onPress={() => act.toggleMore(p.path)}>
                <Text size="caption" mono color={C.ice}>
                  {more ? '− show fewer' : `+ ${p.sessions.length - v.sessionsShown} more`}
                </Text>
              </Button>
            </Box>
          )}
        </Box>
      </Box>
    )
  }

  const projects = panel(
    'projects',
    '02',
    'PROJECTS',
    searching ? `# matching “${u.query.trim()}”` : `# ${v.matched.length} projects, newest first`,
    C.lilac,
    '',
    <Box flexDirection="column" gap="xs" paddingY="xs">
      <Box marginX="sm" alignSelf="flex-start" backgroundColor={C.ink}>
        <Input key="search" placeholder="Find a project…" value={u.query} submitLabel="↵" onInput={act.setQuery} onSubmit={act.submitQuery} />
      </Box>
      {v.matched.length === 0 && (
        <Box paddingX="sm">
          <Text size="caption" mono color={C.faint}>
            no project matches · add a folder with the folder button above
          </Text>
        </Box>
      )}
      <Box flexDirection="column">{v.shown.map(projectBlock)}</Box>
      {v.hidden > 0 && (
        <Box flexDirection="row" paddingX="sm">
          <Button key="all-projects" plain onPress={act.showAllProjects}>
            <Text size="caption" mono color={C.ice}>
              + show all {v.matched.length} projects
            </Text>
          </Button>
        </Box>
      )}
    </Box>,
  )

  return (
    <Box flexDirection="column" gap="sm" backgroundColor={C.bg} paddingBottom="sm">
      {topBar}
      {tabs}
      {form}
      {activity}
      {projects}
    </Box>
  )
}

