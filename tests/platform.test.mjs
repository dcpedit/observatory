import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  appDataRoots,
  appWindowBrowsers,
  isWindowsPath,
  joinPath,
  lastSegment,
  nodeCandidates,
  openUrlArgv,
  parentOf,
  pathKey,
  segments,
  sepOf,
  tildify,
  trimSep,
  validFolderName,
} from '../companion/platform.mjs'

test('a path says which system it came from', () => {
  for (const p of ['C:\\Users\\me', 'd:/work', 'C:', '\\\\server\\share\\x']) assert.equal(isWindowsPath(p), true, p)
  for (const p of ['/Users/me', '~/work', 'relative/path', '', '/odd\\name']) assert.equal(isWindowsPath(p), false, p)
  assert.equal(sepOf('C:\\a'), '\\')
  assert.equal(sepOf('/a'), '/')
})

test('segments split on either slash on Windows, and only / elsewhere', () => {
  assert.deepEqual(segments('C:\\Users\\me/work'), ['C:', 'Users', 'me', 'work'])
  assert.deepEqual(segments('/Users/me/odd\\name/'), ['Users', 'me', 'odd\\name'])
  assert.equal(lastSegment('D:\\glass'), 'glass')
  assert.equal(lastSegment('/Users/me/alpha/'), 'alpha')
})

test('parentOf stops at a root', () => {
  assert.equal(parentOf('/Users/me/alpha'), '/Users/me')
  assert.equal(parentOf('/Users/me/alpha/'), '/Users/me')
  assert.equal(parentOf('/alpha'), '/')
  assert.equal(parentOf('/'), '/')
  assert.equal(parentOf('C:\\Users\\me\\alpha'), 'C:\\Users\\me')
  assert.equal(parentOf('D:\\glass'), 'D:\\')
  assert.equal(parentOf('D:\\'), 'D:\\')
  assert.equal(parentOf('C:/Users/me'), 'C:/Users')
  assert.equal(parentOf('\\\\server\\share\\x'), '\\\\server\\share')
  assert.equal(parentOf('\\\\server\\share'), '\\\\server\\share')
})

test('trimSep and joinPath keep a drive whole', () => {
  assert.equal(trimSep('C:\\'), 'C:\\')
  assert.equal(trimSep('C:\\work\\'), 'C:\\work')
  assert.equal(trimSep('/work//'), '/work')
  assert.equal(trimSep('/'), '/')
  assert.equal(joinPath('C:\\', 'new'), 'C:\\new')
  assert.equal(joinPath('C:\\work\\', 'new'), 'C:\\work\\new')
  assert.equal(joinPath('/Users/me/', 'new'), '/Users/me/new')
  assert.equal(joinPath('/', 'new'), '/new')
})

test('tildify shortens what is under home, by that system\'s rules', () => {
  assert.equal(tildify('/Users/me/work', '/Users/me'), '~/work')
  assert.equal(tildify('/Users/me', '/Users/me'), '~')
  assert.equal(tildify('/Users/meow/work', '/Users/me'), '/Users/meow/work')
  assert.equal(tildify('/Users/Me/work', '/Users/me'), '/Users/Me/work')
  assert.equal(tildify('C:\\Users\\me\\work', 'C:\\Users\\me'), '~\\work')
  assert.equal(tildify('c:\\users\\ME\\work', 'C:\\Users\\me'), '~\\work')
  assert.equal(tildify('C:\\Users\\meow', 'C:\\Users\\me'), 'C:\\Users\\meow')
  assert.equal(tildify('D:\\glass', 'C:\\Users\\me'), 'D:\\glass')
  assert.equal(tildify('/x', ''), '/x')
})

test('pathKey reads two Windows spellings of a folder as one', () => {
  assert.equal(pathKey('C:\\Work\\Alpha\\'), pathKey('c:/work/alpha'))
  assert.notEqual(pathKey('/Work/Alpha'), pathKey('/work/alpha'))
})

test('validFolderName knows what Windows refuses', () => {
  assert.equal(validFolderName('my-project'), undefined)
  assert.equal(validFolderName('my-project', true), undefined)
  assert.ok(validFolderName(''))
  assert.ok(validFolderName('a/b'))
  assert.ok(validFolderName('..'))
  assert.equal(validFolderName('what?'), undefined)
  for (const n of ['what?', 'a\\b', 'a:b', 'con', 'NUL.txt', 'LPT1', 'dot.']) assert.ok(validFolderName(n, true), n)
})

test('the desktop app\'s data is looked for where each system keeps it', () => {
  assert.deepEqual(appDataRoots({ platform: 'darwin', home: '/Users/me' }), { fixed: ['/Users/me/Library/Application Support/Claude'], scans: [] })
  const win = appDataRoots({ platform: 'win32', home: 'C:\\Users\\me', appData: 'C:\\Users\\me\\AppData\\Roaming', localAppData: 'C:\\Users\\me\\AppData\\Local' })
  assert.deepEqual(win.fixed, ['C:\\Users\\me\\AppData\\Roaming\\Claude'])
  assert.deepEqual(win.scans, [
    { dir: 'C:\\Users\\me\\AppData\\Local\\Claude-Data', prefix: '', suffix: '' },
    { dir: 'C:\\Users\\me\\AppData\\Local\\Packages', prefix: 'Claude_', suffix: '\\LocalCache\\Roaming\\Claude' },
  ])
  // without the variables, the usual places under home
  assert.deepEqual(appDataRoots({ platform: 'win32', home: 'C:\\Users\\me' }), win)
  assert.deepEqual(appDataRoots({ platform: 'linux', home: '/home/me' }).fixed, ['/home/me/.config/Claude'])
})

test('a link is opened without a shell reading it', () => {
  const url = 'claude://code/new?folder=C%3A%5CUsers%5Cme%5Ca%26b'
  assert.deepEqual(openUrlArgv('darwin', url), ['open', url])
  assert.deepEqual(openUrlArgv('win32', url), ['rundll32.exe', 'url.dll,FileProtocolHandler', url])
  assert.deepEqual(openUrlArgv('linux', url), ['xdg-open', url])
})

test('Windows has Chrome and Edge to draw the map\'s window, and known homes for node', () => {
  const env = { platform: 'win32', home: 'C:\\Users\\me' }
  const browsers = appWindowBrowsers(env)
  assert.ok(browsers[0].endsWith('\\Google\\Chrome\\Application\\chrome.exe'))
  assert.ok(browsers.some(b => b.endsWith('\\Microsoft\\Edge\\Application\\msedge.exe')))
  assert.deepEqual(appWindowBrowsers({ platform: 'darwin', home: '/Users/me' }), [])
  assert.equal(nodeCandidates(env)[0], 'C:\\Program Files\\nodejs\\node.exe')
  assert.ok(nodeCandidates({ platform: 'darwin', home: '/Users/me' }).includes('/opt/homebrew/bin/node'))
})
