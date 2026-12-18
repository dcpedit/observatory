export type SessionStatus = 'running' | 'waiting' | 'done'

export type Session = {
  /** the desktop app's id (local_…), which its deep links open */
  appId: string
  title: string
  /** the project folder this session belongs to */
  project: string
  ranAt: number
  status: SessionStatus
  archived: boolean
  isCurrent: boolean
}

export type Project = {
  path: string
  name: string
  /** the folder holding it, ~ for home */
  parent: string
  lastAt: number
  /** newest first, archived ones left out */
  sessions: Session[]
  /** added by hand in this pane, not found from a session */
  isPinned: boolean
}

export type NewFolderForm = { name: string; parent: string }

export type PaneUi = {
  query: string
  expanded: string[]
  showAll: string[]
  form: NewFolderForm | null
}

declare module 'claude-code' {
  interface PluginState {
    observatory: {
      projects: Shaped<Project[]>
      seen: Shaped<Record<string, number>>
      /** when each session was last opened from the pane, by app id */
      opened: Shaped<Record<string, number>>
      ui: Shaped<PaneUi>
      /** `/observatory demo`: made-up projects in place of real ones */
      demo: Shaped<boolean>
    }
  }
}
