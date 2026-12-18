// Demo mode's projects, from demo-seed.mjs: one expansion for the map's server (--demo) and the
// mod's pane (/observatory demo), so both show the same made-up work. Pure: no I/O, no clock
// of its own, nothing random. The ids look like the desktop app's (local_…) so the map takes
// them, and start local_demo- so neither side ever opens one.

const MIN = 60_000
const RECENT = 48 * 60 // minutes: filler sessions start older than the pane's Recent window

export const DEMO_PREFIX = 'local_demo-'
export const isDemoId = id => typeof id === 'string' && id.startsWith(DEMO_PREFIX)

/**
 * @param {{ fillerTitles: string[], projects: any[] }} seed demo-seed.mjs
 * @param {number} now
 * @param {string} home where ~ points
 * @returns {{ path: string, name: string, parent: string, lastAt: number, isPinned: boolean,
 *   sessions: { appId: string, title: string, project: string, ranAt: number, status: 'running' | 'waiting' | 'done',
 *     archived: boolean, isCurrent: boolean, isRead: boolean, profile: string }[] }[]}
 */
export function demoProjects(seed, now, home = '/Users/demo') {
  const fillers = seed.fillerTitles ?? ['Session']
  return seed.projects.map((p, pi) => {
    const parent = p.parent ?? '~/Developer'
    const path = `${parent.replace(/^~/, home)}/${p.name}`
    const featured = p.featured ?? []
    const count = Math.max(p.sessions ?? 0, featured.length)
    const firstAgo = featured.length ? Math.min(...featured.map(f => f.ago)) : (p.ago ?? 60)
    const oldest = featured.length ? Math.max(...featured.map(f => f.ago)) : (p.ago ?? 60)
    const step = 70 + (pi % 7) * 23 // minutes between older sessions, different per project
    const sessions = []
    for (let i = 0; i < count; i++) {
      const f = featured[i]
      // a project with nothing featured still ran once at its own age
      const ago = f ? f.ago : i === 0 && !featured.length ? firstAgo : Math.max(oldest, RECENT) + (i - featured.length + 1) * step
      sessions.push({
        appId: `${DEMO_PREFIX}${p.name}-${i}`,
        title: f ? f.title : fillers[(i + pi * 5) % fillers.length],
        project: path,
        ranAt: now - ago * MIN,
        status: f?.status ?? 'done',
        archived: false,
        isCurrent: f?.current === true,
        isRead: f?.read === true,
        profile: f?.profile ?? 'filler',
      })
    }
    sessions.sort((a, b) => b.ranAt - a.ranAt)
    return { path, name: p.name, parent, lastAt: sessions[0]?.ranAt ?? 0, isPinned: p.pinned === true, sessions }
  })
}
