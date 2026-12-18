// Host entry tests: the Host half must take its dsh-session helpers from the
// package root. DSH 0.3 dropped the `./surface` subpath export, so any
// specifier under `@deepseek-ai/dsh-session/` fails the plugin entry at import
// time. These tests read index.js as text and never resolve the package.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const entry = await readFile(join(here, '..', 'index.js'), 'utf8')

/** Every module specifier the Host entry pulls in (static or dynamic import). */
const specifiers = [
  ...entry.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]/g),
].map((match) => match[1] ?? match[2] ?? match[3])

/** Local names bound by a named import from one exact specifier. */
function namedImports(specifier) {
  const pattern = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${specifier}['"]`)
  const match = entry.match(pattern)
  if (!match) return []
  return match[1]
    .split(',')
    .map((part) => part.trim().split(/\s+as\s+/)[0])
    .filter(Boolean)
}

test('host entry imports no dsh-session subpath', () => {
  assert.ok(specifiers.length > 0, 'no import specifier found in index.js')
  const subpaths = specifiers.filter((specifier) =>
    specifier.startsWith('@deepseek-ai/dsh-session/'),
  )
  assert.deepEqual(
    subpaths,
    [],
    'import from the @deepseek-ai/dsh-session package root, not a subpath',
  )
})

test('host entry takes the session helpers from the dsh-session root', () => {
  assert.ok(
    specifiers.includes('@deepseek-ai/dsh-session'),
    'index.js does not import the @deepseek-ai/dsh-session package root',
  )
  const names = namedImports('@deepseek-ai/dsh-session')
  for (const helper of ['deriveEventMessage', 'isAppendSurfaceEvent']) {
    assert.ok(
      names.includes(helper),
      `index.js does not import ${helper} from the dsh-session root`,
    )
  }
})
