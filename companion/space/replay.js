import { FINALE } from './completion.js'

// Calls arrive in start order. Compress idle gaps while preserving overlapping work
// and equal timestamps. Times on this clock are seconds, transcript times are ms.
export function timeline(calls, reply = null) {
  const times = new Set()
  for (const t of calls) {
    times.add(t.startedAt)
    if (t.endedAt > t.startedAt) times.add(t.endedAt)
  }
  const clock = new Map()
  let previous, elapsed = 0
  for (const at of [...times].sort((a, b) => a - b)) {
    if (previous !== undefined) elapsed += .35 + Math.log1p((at - previous) / 500)
    clock.set(at, elapsed)
    previous = at
  }
  const duration = Math.min(15, 1.5 + calls.length * 1.2)
  const scale = elapsed ? (duration - .8) / elapsed : 0
  const events = calls.map(t => {
    const cue = clock.get(t.startedAt) * scale
    const end = (clock.get(t.endedAt) ?? clock.get(t.startedAt)) * scale
    return { cue, finish: Math.max(cue, end) }
  })
  const capital = reply && events[calls.indexOf(reply)]
  return { events, duration: capital ? Math.max(duration, capital.cue + FINALE) : duration }
}
