import test from 'node:test'
import assert from 'node:assert/strict'
import { endsTurn } from '../companion/turn.mjs'
import { finalReply, finaleTime } from '../companion/space/completion.js'
import { timeline } from '../companion/space/replay.js'
import { cityAt, settlement } from '../companion/space/city.js'
import { callSites, GROUND } from '../companion/space/world.js'
import { len } from '../companion/space/util.js'

test('only an explicit, successful end of turn can become a reply', () => {
  const turn = { message: { stop_reason: 'end_turn' } }
  assert.equal(endsTurn(turn), true)
  for (const stop_reason of [undefined, null, 'tool_use', 'max_tokens', 'stop_sequence', 'refusal']) {
    assert.equal(endsTurn({ message: { stop_reason } }), false)
  }
  for (const flag of ['isApiErrorMessage', 'isSidechain', 'error']) {
    assert.equal(endsTurn({ ...turn, [flag]: true }), false)
  }
})

test('only the latest main-thread event can finish a prompt', () => {
  const reply = { name: 'Reply', status: 'done', startedAt: 20 }
  const child = { ...reply, parent: 'agent', startedAt: 40 }
  assert.equal(finalReply([child]), null)
  assert.equal(finalReply([reply, child, { name: 'Read', startedAt: 10 }]), reply)
  assert.equal(finalReply([reply, { name: 'Note', startedAt: 30 }]), null)
  assert.equal(finalReply([{ ...reply, status: 'stopped' }]), null)
})

test('live and replay finish in three seconds, snapshots open settled', () => {
  const reply = { startedAt: 20 }
  assert.equal(finaleTime(reply, null, 50), 3)
  assert.equal(finaleTime({ receivedAt: 100 }, null, 900), .8)
  assert.equal(finaleTime(null, null, 900), -1)
  for (const calls of [[reply], [{ startedAt: 1 }, reply]]) {
    const { events, duration } = timeline(calls, reply)
    reply.cue = events.at(-1).cue
    assert.equal(duration, reply.cue + 3)
    assert.ok(finaleTime(reply, { time: duration }) > 2.99)
    assert.ok(finaleTime(reply, { time: reply.cue - .1 }) < 0)
  }
})

test('the capital retains the thinking streets and its districts follow the globe', () => {
  const { next: [home, fly] } = callSites([])
  const args = ['planet', 0, home, fly]
  const preview = cityAt(...args)
  const village = settlement(...args, 'village')
  assert.ok(village.streets.length >= 3 && village.streets.length <= 15)
  const capital = settlement(...args, 'capital', preview)
  assert.deepEqual(capital, settlement(...args, 'capital'))
  assert.deepEqual(capital.streets.slice(0, preview.streets.length), preview.streets)
  const added = capital.streets.filter(s => s.district)
  assert.ok(added.length > 100)
  for (const s of added) assert.ok(Math.abs(len(s.to) - GROUND) < 1e-8)
})
