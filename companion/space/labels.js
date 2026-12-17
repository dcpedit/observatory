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

// Trim to the actual available space, including wide glyphs and the ellipsis.
function fit(ctx, text, width) {
  text = text.trim().replace(/\s+/g, ' ')
  if (ctx.measureText(text).width <= width) return text
  const chars = Array.from(text)
  let lo = 0, hi = chars.length
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= width) lo = mid
    else hi = mid
  }
  return chars.slice(0, lo).join('') + '…'
}

const ice = '#86dcff'
const pulse = () => .78 + .22 * Math.sin(performance.now() / 340)

export function drawLeader(ctx, { c, edge, opacity, color, pulse }) {
  const [x, y] = c.point, dir = c.side ? 1 : -1
  const bend = Math.min(Math.abs(edge - x) * .6, Math.abs(c.y - y) + 10)
  const forward = (edge - x) * dir > 0
  const bx = forward ? x + dir * bend : edge - dir * 12, by = forward ? c.y : y
  ctx.globalAlpha = opacity * (.46 + .44 * c.accent)
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  const start = Math.min(1, 3 / Math.hypot(bx - x, by - y))
  ctx.moveTo(x + (bx - x) * start, y + (by - y) * start)
  ctx.lineTo(bx, by); ctx.lineTo(edge, c.y)
  ctx.stroke()
  if (Math.hypot(x - bx, y - by) > 9 && Math.abs(y - c.y) > 4) ctx.fillRect(bx - 1.5, by - 1.5, 3, 3)
  ctx.globalAlpha = opacity * (.78 + .22 * c.accent)
  ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2)
  ctx.stroke()
  const length = Math.hypot(bx - edge, by - c.y)
  if (pulse >= 0 && pulse < 1) {
    // Travel at a constant screen speed through the elbow, even as the label moves.
    const first = Math.hypot(bx - x, by - y)
    const distance = pulse * (first + length)
    const second = distance >= first
    const t = second ? (distance - first) / (length || 1) : distance / first
    const px = second ? bx + (edge - bx) * t : x + (bx - x) * t
    const py = second ? by + (c.y - by) * t : y + (by - y) * t
    ctx.save()
    ctx.fillStyle = '#edfffa'; ctx.shadowColor = color; ctx.shadowBlur = 7
    ctx.beginPath(); ctx.arc(px, py, 2, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
  }
  if (length > 2) {
    const f = Math.min(1, 13 / length)
    ctx.beginPath(); ctx.moveTo(edge, c.y)
    ctx.lineTo(edge + (bx - edge) * f, c.y + (by - c.y) * f)
    ctx.lineWidth = 1.5; ctx.stroke()
  }
}

// Paint in local coordinates so the bevel, accent rail and brackets move together.
export function drawCaption(ctx, item, width, height, font, reducedMotion) {
  const { c, left, opacity, color, selected, code, detail, volume, age, running, waiting } = item
  const [title, info, tint] = c.text
  const w = width - 1, h = height - 1, rail = c.side ? 0 : w
  ctx.save()
  ctx.translate(left + .5, c.y - height / 2 + .5)
  ctx.globalAlpha = opacity
  ctx.beginPath()
  ctx.moveTo(0, 0); ctx.lineTo(w - 7, 0); ctx.lineTo(w, 7)
  ctx.lineTo(w, h); ctx.lineTo(7, h); ctx.lineTo(0, h - 7); ctx.closePath()
  const surface = ctx.createLinearGradient(0, 0, 0, h)
  surface.addColorStop(0, selected ? '#132e47fa' : '#0b192de0')
  surface.addColorStop(1, '#030917df')
  ctx.fillStyle = surface; ctx.fill()
  ctx.lineWidth = 1
  ctx.globalAlpha = opacity * (.36 + .55 * c.accent)
  ctx.strokeStyle = color; ctx.stroke()
  ctx.globalAlpha = opacity * (running && !reducedMotion ? pulse() : 1)
  ctx.fillStyle = color
  ctx.fillRect(rail - 1, h / 2 - 10, 2, 20)
  if (item.pulse > .92 && item.pulse < 1.5) {
    ctx.globalAlpha = opacity * (1.5 - item.pulse) / .58
    ctx.fillStyle = '#fff'; ctx.shadowBlur = 8; ctx.shadowColor = color
    ctx.fillRect(rail - 1, h / 2 - 10, 2, 20); ctx.shadowBlur = 0
  }
  ctx.globalAlpha = opacity
  if (selected) {
    ctx.strokeStyle = ice; ctx.lineWidth = 1.5
    ctx.shadowColor = ice; ctx.shadowBlur = 5
    ctx.beginPath()
    ctx.moveTo(-1, 7); ctx.lineTo(-1, -1); ctx.lineTo(8, -1)
    ctx.moveTo(w - 8, h + 1); ctx.lineTo(w + 1, h + 1); ctx.lineTo(w + 1, h - 7)
    ctx.stroke(); ctx.shadowBlur = 0
  }
  ctx.textBaseline = 'middle'
  const y = 11, meta = 26, pad = 9
  let x = pad
  if (code && width >= 132) {
    ctx.font = font(9); ctx.fillStyle = color
    ctx.fillText(code, x, y)
    x += Math.ceil(ctx.measureText(code).width) + 9
  }
  ctx.fillStyle = c.accent > .5 ? '#ffffff' : '#e0edff'
  ctx.font = font(11, 700)
  ctx.fillText(fit(ctx, title, w - x - pad), x, y)
  ctx.font = font(10)
  const metadata = (waiting ? '◆ ' : '') + info
  const textWidth = ctx.measureText(metadata).width
  let end = w - pad
  if (age && width >= 145 && textWidth + ctx.measureText(age).width + 8 <= w - 2 * pad) {
    ctx.fillStyle = '#abc0da'
    end -= ctx.measureText(age).width
    ctx.fillText(age, end, meta)
    end -= 8
    const slots = Math.min(10, Math.floor((end - pad - textWidth - 8) / 4))
    if (slots >= 4) {
      end -= slots * 4
      for (let i = 0; i < slots; i++) {
        ctx.fillStyle = i < volume * slots ? color : '#30445e'
        ctx.fillRect(end + i * 4, meta - 3, 3, 6)
      }
    }
  }
  ctx.fillStyle = tint
  ctx.fillText(fit(ctx, metadata, end - pad), pad, meta)
  if (selected) {
    ctx.font = font(9); ctx.fillStyle = ice
    ctx.fillText(fit(ctx, detail, w - 2 * pad), pad, 40)
  }
  ctx.restore()
}

// Find the closest label center outside the reserved vertical intervals.
// Each interval already includes clearance for half the label height.
export function clearSlot(goal, top, bottom, zones) {
  let best = null
  for (const y of [goal, top, bottom, ...zones.flat()]) {
    if (y < top || y > bottom || zones.some(([a, b]) => y > a + .01 && y < b - .01)) continue
    if (best === null || Math.abs(goal - y) < Math.abs(goal - best)) best = y
  }
  return best
}
