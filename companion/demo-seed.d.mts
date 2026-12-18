export type DemoFeatured = { title: string; status: 'running' | 'waiting' | 'done'; ago: number; profile: string; current?: boolean; read?: boolean }
export type DemoSeedProject = { name: string; parent?: string; sessions?: number; ago?: number; pinned?: boolean; featured?: DemoFeatured[] }
export declare const seed: { fillerTitles: string[]; projects: DemoSeedProject[] }
