export declare const DEMO_PREFIX: string
export declare const isDemoId: (id: unknown) => boolean
export type DemoSession = {
  appId: string
  title: string
  project: string
  ranAt: number
  status: 'running' | 'waiting' | 'done'
  archived: boolean
  isCurrent: boolean
  isRead: boolean
  profile: string
}
export type DemoProject = { path: string; name: string; parent: string; lastAt: number; isPinned: boolean; sessions: DemoSession[] }
export declare function demoProjects(seed: unknown, now: number, home?: string): DemoProject[]
