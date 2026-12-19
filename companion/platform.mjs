// What differs between macOS, Windows and Linux, in one place: how paths are spelled, where
// the desktop app keeps its records, and which command opens a link.
//
// Pure functions and no imports: the mod (which has no Node) and the server both use this.
// A platform is Node's name for it: 'darwin', 'win32', anything else is treated as Linux.

// ── paths, read by their own spelling: a path says which system it came from

/** `C:\…`, `C:/…` or `\\server\share`. */
export const isWindowsPath = path => /^[A-Za-z]:[\\/]/.test(path) || /^[A-Za-z]:$/.test(path) || path.startsWith('\\\\')

export const sepOf = path => (isWindowsPath(path) ? '\\' : '/')

// On Windows both slashes separate; elsewhere a backslash is an ordinary character.
const SEPS = path => (isWindowsPath(path) ? /[\\/]+/ : /\/+/)

export const segments = path => path.split(SEPS(path)).filter(Boolean)

export const lastSegment = path => segments(path).pop() ?? path

/** Without its trailing separators, a drive (`C:\`) or `/` kept whole. */
export function trimSep(path) {
  if (!isWindowsPath(path)) return path.replace(/\/+$/, '') || (path ? '/' : '')
  const cut = path.replace(/[\\/]+$/, '')
  return /^[A-Za-z]:$/.test(cut) ? `${cut}\\` : cut
}

export function parentOf(path) {
  const p = trimSep(path)
  if (!isWindowsPath(p)) {
    const i = p.lastIndexOf('/')
    return i <= 0 ? '/' : p.slice(0, i)
  }
  const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'))
  // a drive or a share is its own parent
  if (i < 0 || (p.startsWith('\\\\') && segments(p).length <= 2)) return p
  return trimSep(p.slice(0, i + 1))
}

export function joinPath(parent, name) {
  const p = trimSep(parent)
  const sep = sepOf(parent)
  return p.endsWith(sep) ? `${p}${name}` : `${p}${sep}${name}`
}

/** One spelling per folder, for telling two paths apart: Windows ignores case and slash. */
export const pathKey = path => (isWindowsPath(path) ? trimSep(path).replace(/\//g, '\\').toLowerCase() : path)

export function tildify(path, home) {
  if (!home) return path
  const h = trimSep(home)
  const same = isWindowsPath(h) ? (a, b) => pathKey(a) === pathKey(b) : (a, b) => a === b
  if (same(path, h)) return '~'
  const next = path[h.length]
  const isUnder = same(path.slice(0, h.length), h) && (next === '/' || (next === '\\' && isWindowsPath(h)))
  return isUnder ? `~${path.slice(h.length)}` : path
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** A folder name typed by hand: one segment, nothing that escapes the parent. undefined = fine. */
export function validFolderName(name, isWindows = false) {
  const n = name.trim()
  if (!n) return 'Type a folder name'
  if (n.includes('/') || n.includes('\0')) return 'A folder name cannot contain /'
  if (n === '.' || n === '..') return 'Pick another name'
  if (!isWindows) return undefined
  if (/[<>:"\\|?*\x00-\x1f]/.test(n)) return 'A folder name cannot contain < > : " \\ | ? *'
  if (n.endsWith('.')) return 'A folder name cannot end with a dot'
  if (WINDOWS_RESERVED.test(n)) return 'Windows keeps that name for itself'
  return undefined
}

// ── the desktop app

/**
 * Where the Claude desktop app may keep its data (`claude-code-sessions`, its presets).
 * `fixed` are folders to try as they are. Each of `scans` names a folder whose children
 * starting with `prefix` each hold one at `suffix`: Windows installs name theirs after the
 * package, so it cannot be spelled ahead of time.
 *
 * @param {{ platform: string, home: string, appData?: string, localAppData?: string, xdgConfig?: string }} env
 * @returns {{ fixed: string[], scans: { dir: string, prefix: string, suffix: string }[] }}
 */
export function appDataRoots({ platform, home, appData, localAppData, xdgConfig }) {
  if (platform === 'darwin') return { fixed: [`${home}/Library/Application Support/Claude`], scans: [] }
  if (platform === 'win32') {
    const local = localAppData || `${home}\\AppData\\Local`
    const roaming = appData || `${home}\\AppData\\Roaming`
    return {
      // the installer from claude.ai, before and after the app became a Store-style package
      fixed: [`${roaming}\\Claude`],
      scans: [
        { dir: `${local}\\Claude-Data`, prefix: '', suffix: '' },
        { dir: `${local}\\Packages`, prefix: 'Claude_', suffix: '\\LocalCache\\Roaming\\Claude' },
      ],
    }
  }
  return { fixed: [`${xdgConfig || `${home}/.config`}/Claude`], scans: [] }
}

/** The command that hands a link (https, or the app's own claude://) to whatever opens it. */
export function openUrlArgv(platform, url) {
  if (platform === 'darwin') return ['open', url]
  // not `cmd /c start`: a link's & and % would be read by the shell
  if (platform === 'win32') return ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
  return ['xdg-open', url]
}

/**
 * Browsers that can show a page in a chromeless window (`--app=`), most wanted first.
 * macOS is not here: it starts Chrome by name through `open`.
 */
export function appWindowBrowsers({ platform, home, localAppData, programFiles, programFilesX86 }) {
  if (platform === 'win32') {
    const local = localAppData || `${home}\\AppData\\Local`
    const bases = [programFiles || 'C:\\Program Files', programFilesX86 || 'C:\\Program Files (x86)', local]
    return [
      ...bases.map(b => `${b}\\Google\\Chrome\\Application\\chrome.exe`),
      // Edge ships with Windows, so there is nearly always a window to be had
      ...bases.map(b => `${b}\\Microsoft\\Edge\\Application\\msedge.exe`),
    ]
  }
  if (platform === 'darwin') return []
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
}

/** Where node is usually installed, for when it is not on the PATH the app was started with. */
export function nodeCandidates({ platform, home, localAppData, programFiles, nvmSymlink }) {
  if (platform === 'win32') {
    const local = localAppData || `${home}\\AppData\\Local`
    return [
      `${programFiles || 'C:\\Program Files'}\\nodejs\\node.exe`,
      ...(nvmSymlink ? [`${nvmSymlink}\\node.exe`] : []),
      `${local}\\Volta\\bin\\node.exe`,
      `${home}\\scoop\\apps\\nodejs\\current\\node.exe`,
      `${home}\\scoop\\apps\\nodejs-lts\\current\\node.exe`,
    ]
  }
  return ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']
}
