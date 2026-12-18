import test from 'node:test'
import assert from 'node:assert/strict'
import { flightFrame, flightProgress, nearestAngle } from '../companion/space/camera.js'
import { orbitSweep } from '../companion/space/world.js'

const levels = [
  { dist: 520, yaw: .6, pitch: .54 },
  { dist: 95, yaw: .6, pitch: 1.12 },
  { dist: 3.9, yaw: .6, pitch: .72 },
  { dist: 1.55, yaw: .48, pitch: .34 },
]
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b)

test('each zoom and shortcut follows a monotone, reversible route', () => {
  for (const [i, j] of [[0,1], [1,2], [2,3], [0,3], [1,3]]) {
    const from = levels[i], to = levels[j]
    let prev = flightFrame(from, to, 0)
    for (let n = 1; n <= 100; n++) {
      const pose = flightFrame(from, to, n / 100)
      const reverse = flightFrame(to, from, 1 - n / 100)
      for (const key of ['dist','yaw','pitch']) {
        close(pose[key], reverse[key])
        assert.ok((pose[key] - prev[key]) * (to[key] - from[key]) >= 0)
      }
      close(pose.pan, 1 - reverse.pan)
      assert.ok(pose.pan >= prev.pan)
      // In units of the current viewport the destination only gets closer.
      assert.ok((1 - pose.pan) / pose.dist <= (1 - prev.pan) / prev.dist)
      prev = pose
    }
    close(prev.pan, 1)
  }
})

test('a delayed shortcut holds still and a failed or timed-out shortcut commits to the system', () => {
  for (const missing of [true, false]) {
    const flight = { waitFor: 'session', start: 500, duration: 1150 }
    assert.equal(flightProgress(flight, 1300, false), 0)
    assert.equal(flight.waitFor, 'session')
    const fallback = missing ? 1400 : 3000
    assert.equal(flightProgress(flight, fallback, missing), 0)
    assert.equal(flight.waitFor, null)
    assert.equal(flightProgress(flight, fallback + 575, false), .5)
  }
})

test('a reversal starts at the displayed pose and uses the nearest globe orientation', () => {
  const pose = flightFrame(levels[2], levels[3], .41)
  const reversed = flightFrame(pose, levels[2], 0)
  for (const key of ['yaw','pitch','dist']) close(pose[key], reversed[key])
  close(nearestAngle(8 * Math.PI + .1, -.1), .1)
  close(nearestAngle(-Math.PI + .1, Math.PI - .1), Math.PI + .1)
})

test('planet approach and departure keep the same illuminated side', () => {
  for (let i = 0; i < 360; i++) {
    const yaw = i * Math.PI / 180
    const end = yaw - .28 * orbitSweep({ rel: [1,0,0] }, yaw)
    for (let j = 0; j <= 20; j++) {
      const pose = flightFrame({ ...levels[2], yaw }, { ...levels[3], yaw: end }, j / 20)
      assert.ok(Math.cos(yaw) * Math.cos(pose.yaw) >= -1e-12)
    }
  }
})
