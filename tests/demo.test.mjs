import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoProjects, isDemoId } from '../companion/demo.mjs'
import { seed } from '../companion/demo-seed.mjs'

const NOW = 1_800_000_000_000

test('the demo seed expands the same way every time', () => {
  assert.deepEqual(demoProjects(seed, NOW), demoProjects(seed, NOW))
})

test('demo sessions are all demo ids, unique, under a made-up home', () => {
  const list = demoProjects(seed, NOW)
  const ids = list.flatMap(p => p.sessions.map(s => s.appId))
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every(isDemoId))
  assert.ok(list.every(p => p.path.startsWith('/Users/demo/')))
})

test('the seed covers every state the pane draws', () => {
  const all = demoProjects(seed, NOW).flatMap(p => p.sessions)
  for (const status of ['running', 'waiting', 'done']) assert.ok(all.some(s => s.status === status), status)
  assert.equal(all.filter(s => s.isCurrent).length, 1)
  assert.ok(all.some(s => s.isRead))
  assert.ok(demoProjects(seed, NOW).some(p => p.isPinned && p.sessions.length === 0))
})

test('sessions are newest first in each project', () => {
  for (const p of demoProjects(seed, NOW)) {
    const at = p.sessions.map(s => s.ranAt)
    assert.deepEqual(at, [...at].sort((a, b) => b - a), p.name)
  }
})
