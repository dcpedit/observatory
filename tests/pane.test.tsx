import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'observatory',
  component: 'Pane',
  requestId: 'observatory',
  props: {
    title: 'Observatory',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const PROJECT = {
  path: '/Users/me/Developer/projects/alpha',
  name: 'alpha',
  parent: '~/Developer/projects',
  lastAt: 1,
  isPinned: false,
  sessions: [
    { appId: 'local_a1', title: 'Fix login', project: '/Users/me/Developer/projects/alpha', ranAt: 1, status: 'done', archived: false, isCurrent: false },
  ],
}

test('the pane draws empty, and New folder opens its form', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Projects · 0|# 0 projects/ }))?.text).toMatch(/Projects · 0|# 0 projects/)
    await ui.press({ key: 'new-folder' })
    expect(await ui.find({ key: 'new-name' })).toBeDefined()
    await ui.press({ key: 'create-cancel' })
    expect(await ui.find({ key: 'new-name' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a project expands to show New session and its sessions', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('state.get', (_, e, next) =>
    e.key === 'projects' ? { value: { value: { shape: 'projects-1', value: [PROJECT] }, version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: `n-${PROJECT.path}` })).toBeUndefined()
  await ui.press({ key: `p-${PROJECT.path}` })
  expect(await ui.find({ key: `n-${PROJECT.path}` })).toBeDefined()
  expect(await ui.find({ key: `s-${PROJECT.path}-local_a1` })).toBeDefined()
  await ui.unmount()
})

test('a Recent row stays until its remove button is pressed', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('state.get', (_, e, next) =>
    e.key === 'projects' ? { value: { value: { shape: 'projects-1', value: [PROJECT] }, version: 1 } } : next(e),
  )
  // opening a session shells out to `open`; nothing to run here
  on('process.run', () => ({ deny: 'not in a test' }))
  on('ui.toast', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'f-local_a1' })
    expect(await ui.find({ key: 'f-local_a1' })).toBeDefined()
    await ui.press({ key: 'x-local_a1' })
    expect(await ui.find({ key: 'f-local_a1' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a Recent row is unread until it is opened', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('state.get', (_, e, next) =>
    e.key === 'projects' ? { value: { value: { shape: 'projects-1', value: [PROJECT] }, version: 1 } } : next(e),
  )
  on('process.run', () => ({ deny: 'not in a test' }))
  on('ui.toast', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /1 unread/ })).toBeDefined()
  await ui.press({ key: 'f-local_a1' })
  expect(await ui.find({ type: 'Text', text: /1 unread/ })).toBeUndefined()
  expect(await ui.find({ key: 'f-local_a1' })).toBeDefined()
  await ui.unmount()
})

test('the row above the prompt holds the pane toggle', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'observatory',
      component: 'AbovePrompt',
      surface,
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
    })
    expect(await ui.find({ key: 'toggle-pane' })).toBeDefined()
    await ui.unmount()
  }
})

test('/observatory demo shows made-up projects and writes nothing', async ($, on) => {
  on('clock.now', () => ({ value: 1_800_000_000_000 }))
  const stored: string[] = []
  on('store.set', (_, e) => {
    stored.push(e.key)
    return { value: undefined }
  })
  on('process.run', () => ({ deny: 'not in a test' }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.command.run({ command: 'observatory', args: 'demo', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'p-/Users/demo/Developer/atlas-api' })
  expect(await ui.find({ key: 'n-/Users/demo/Developer/atlas-api' })).toBeDefined()
  // a demo session opens nothing and is not written to the store
  await ui.press({ key: 'f-local_demo-ledger-0' })
  await ui.press({ key: 'x-local_demo-ledger-0' })
  expect(await ui.find({ key: 'f-local_demo-ledger-0' })).toBeUndefined()
  expect(stored.filter(k => k === 'seen' || k === 'opened')).toEqual([])
  await ui.unmount()
})
