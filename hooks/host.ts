// The machine the mod runs on: which system it is, where the desktop app keeps its records,
// and the few things that take a command of the system's own (opening a link, the folder
// picker, making a folder). What differs between systems is spelled in companion/platform.mjs;
// this file is the part that needs `$` to ask.

import type { EngineInterface } from 'claude-code'

import { appDataRoots, isWindowsPath, nodeCandidates, openUrlArgv, trimSep } from '../companion/platform.mjs'
import type { PlatformEnv } from '../companion/platform.mjs'

export type Host = PlatformEnv & { platform: 'darwin' | 'win32' | 'linux' }

const SESSIONS = 'claude-code-sessions'

export async function readHost($: EngineInterface): Promise<Host> {
  if ((await $.env.get('OS')) === 'Windows_NT') {
    return {
      platform: 'win32',
      // HOME is only set under some shells, and then sometimes spelled the POSIX way
      home: (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '',
      appData: await $.env.get('APPDATA'),
      localAppData: await $.env.get('LOCALAPPDATA'),
      programFiles: await $.env.get('ProgramFiles'),
      programFilesX86: await $.env.get('ProgramFiles(x86)'),
      nvmSymlink: await $.env.get('NVM_SYMLINK'),
    }
  }
  const home = (await $.env.get('HOME')) ?? ''
  const uname = await $.process.run(['uname', '-s'], { timeoutMs: 5000 }).catch(() => undefined)
  if (uname?.exitCode === 0 && uname.stdout.trim() === 'Linux') return { platform: 'linux', home, xdgConfig: await $.env.get('XDG_CONFIG_HOME') }
  return { platform: 'darwin', home }
}

let roots: string[] = []

/** The desktop app's data folders that hold session records. Looked for again until one is found. */
export async function appRoots($: EngineInterface, host: Host): Promise<string[]> {
  if (roots.length) return roots
  const { fixed, scans } = appDataRoots(host)
  const tries = [...fixed]
  for (const s of scans)
    for (const entry of await $.fs.list(s.dir).catch(() => []))
      if (entry.kind === 'dir' && entry.name.startsWith(s.prefix)) tries.push(`${s.dir}${host.platform === 'win32' ? '\\' : '/'}${entry.name}${s.suffix}`)
  const found: string[] = []
  for (const dir of tries) if (await $.fs.exists(`${dir}/${SESSIONS}`).catch(() => false)) found.push(dir)
  roots = found
  return found
}

/** Hands a link to the system: a page to the browser, claude:// to the desktop app. */
export async function openUrl($: EngineInterface, host: Host, url: string): Promise<boolean> {
  const done = await $.process.run(openUrlArgv(host.platform, url), { timeoutMs: 10_000 }).catch(() => undefined)
  return done?.exitCode === 0
}

// Windows PowerShell ships with every Windows. The script takes what it is given from the
// environment, never from its own text, so no path or prompt is ever read as code.
const powershell = (script: string[]) => ['powershell.exe', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script.join('; ')]

const PICK_FOLDER = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
  '$d.Description = $env:OBSERVATORY_PROMPT',
  '$d.ShowNewFolderButton = $true',
  'if ($env:OBSERVATORY_START) { $d.SelectedPath = $env:OBSERVATORY_START }',
  // an owner that stays on top, or the dialog opens behind the app
  '$o = New-Object System.Windows.Forms.Form',
  '$o.TopMost = $true',
  'if ($d.ShowDialog($o) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) } else { exit 1 }',
]

/** The system's folder picker. undefined when cancelled. */
export async function chooseFolder($: EngineInterface, host: Host, prompt: string, start: string): Promise<string | undefined> {
  const from = start && (await $.fs.exists(start).catch(() => false)) ? start : ''
  const timeoutMs = 600_000
  let argv: string[]
  let env: Record<string, string> | undefined
  if (host.platform === 'win32') {
    argv = powershell(PICK_FOLDER)
    env = { OBSERVATORY_PROMPT: prompt, ...(from ? { OBSERVATORY_START: from } : {}) }
  } else if (host.platform === 'darwin') {
    const clean = (s: string) => s.replace(/["\\]/g, '')
    const at = from ? ` default location (POSIX file "${clean(from)}")` : ''
    argv = ['osascript', '-e', `POSIX path of (choose folder with prompt "${clean(prompt)}"${at})`]
  } else {
    argv = ['zenity', '--file-selection', '--directory', `--title=${prompt}`, ...(from ? [`--filename=${trimSep(from)}/`] : [])]
  }
  const done = await $.process.run(argv, { timeoutMs, ...(env ? { env } : {}) }).catch(() => undefined)
  if (!done || done.exitCode !== 0) return undefined
  const path = trimSep(done.stdout.trim())
  return path || undefined
}

/** Makes a folder and any missing ones above it. */
export async function makeFolder($: EngineInterface, folder: string): Promise<boolean> {
  const done = isWindowsPath(folder)
    ? await $.process
        .run(powershell(['[void][IO.Directory]::CreateDirectory($env:OBSERVATORY_FOLDER)']), { timeoutMs: 10_000, env: { OBSERVATORY_FOLDER: folder } })
        .catch(() => undefined)
    : await $.process.run(['mkdir', '-p', '--', folder], { timeoutMs: 10_000 }).catch(() => undefined)
  return done?.exitCode === 0
}

// The app is not started from a shell, so node may not be on its PATH.
export async function findNode($: EngineInterface, host: Host): Promise<string | undefined> {
  const isWindows = host.platform === 'win32'
  const direct = await $.process.run(isWindows ? ['node', '--version'] : ['/usr/bin/env', 'node', '--version'], { timeoutMs: 5000 }).catch(() => undefined)
  if (direct?.exitCode === 0) return 'node'
  if (!isWindows) {
    // a login shell knows about nvm, fnm and the like
    const shell = await $.process.run([host.platform === 'darwin' ? '/bin/zsh' : '/bin/bash', '-lic', 'command -v node'], { timeoutMs: 10_000 }).catch(() => undefined)
    const found = shell?.stdout
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.startsWith('/') && l.endsWith('/node'))
      .pop()
    if (found) return found
  }
  for (const path of nodeCandidates(host)) if (await $.fs.exists(path).catch(() => false)) return path
  return undefined
}
