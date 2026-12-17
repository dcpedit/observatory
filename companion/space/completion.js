export function finalReply(events) {
  let last = null
  for (const t of events) {
    if (!t.parent && (!last || t.startedAt >= last.startedAt)) last = t
  }
  return last?.name === 'Reply' && last.status === 'done' ? last : null
}

export const FINALE = 3
export const CAPTION_AT = 2.4
// Snapshots already show a settled world. Only a new event or replay runs
// the sequence, with the same clock for lights, route and caption.
export function finaleTime(reply, replay, now) {
  if (!reply) return -1
  if (replay) return Math.min(FINALE, replay.time - reply.cue)
  if (reply.receivedAt == null) return FINALE
  return Math.min(FINALE, Math.max(0, (now - reply.receivedAt) / 1000))
}
