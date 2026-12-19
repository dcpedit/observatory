export type Platform = 'darwin' | 'win32' | 'linux'
export type PlatformEnv = {
  platform: string
  home: string
  appData?: string
  localAppData?: string
  xdgConfig?: string
  programFiles?: string
  programFilesX86?: string
  nvmSymlink?: string
}
export declare const isWindowsPath: (path: string) => boolean
export declare const sepOf: (path: string) => '/' | '\\'
export declare const segments: (path: string) => string[]
export declare const lastSegment: (path: string) => string
export declare function trimSep(path: string): string
export declare function parentOf(path: string): string
export declare function joinPath(parent: string, name: string): string
export declare const pathKey: (path: string) => string
export declare function tildify(path: string, home: string): string
export declare function validFolderName(name: string, isWindows?: boolean): string | undefined
export declare function appDataRoots(env: PlatformEnv): { fixed: string[]; scans: { dir: string; prefix: string; suffix: string }[] }
export declare function openUrlArgv(platform: string, url: string): string[]
export declare function appWindowBrowsers(env: PlatformEnv): string[]
export declare function nodeCandidates(env: PlatformEnv): string[]
