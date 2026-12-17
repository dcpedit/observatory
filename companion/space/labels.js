// Rank within each interaction/activity tier. An existing label only wins
// ties, so an older caption cannot permanently block newer activity.
export function labelOrder(level, priority, retained) {
  const recent = level === 0 ? o => o.project.lastAt
    : level === 1 ? o => o.session.ranAt
    : level === 2 ? o => -o.k : () => 0
  const rank = level === 0 ? o => o.scr[2] : level === 1 ? o => o.rank : o => o.k
  return (a, b) => priority(a) - priority(b) || recent(b) - recent(a) ||
    Number(retained(b)) - Number(retained(a)) || rank(a) - rank(b)
}

// Near the centre, a short leader to the other column is preferable to
// dropping a recent object. Keep distant objects on their own side.
export function labelSide(preferred, offset, width, remaining) {
  return remaining[preferred] <= 0 && remaining[1 - preferred] > 0 &&
    Math.abs(offset) <= width * .15 ? 1 - preferred : preferred
}
