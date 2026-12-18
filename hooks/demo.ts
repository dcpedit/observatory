// The pane's side of demo mode: companion/demo.mjs expands companion/demo-seed.mjs, the same
// seed the map's --demo serves, so the pane and the map show the same made-up work.

import { seed } from '../companion/demo-seed.mjs'
import { demoProjects as expand, isDemoId as isDemo } from '../companion/demo.mjs'
import type { Project } from '../types'

export const isDemoId = (id: string): boolean => isDemo(id)

/** The demo's projects, under a made-up home so no real path shows. */
export const demoProjects = (now: number): Project[] =>
  expand(seed, now).map(({ sessions, ...p }) => ({
    ...p,
    sessions: sessions.map(({ isRead: _r, profile: _p, ...s }) => s),
  }))

/** The demo sessions the seed marks as already read, for the pane's unread marks. */
export const demoReadIds = (now: number): string[] =>
  expand(seed, now)
    .flatMap(p => p.sessions)
    .filter(s => s.isRead)
    .map(s => s.appId)
