import { afterEach, beforeEach, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { checkSourceSize } from '../scripts/check-source-size.mjs'

let root
beforeEach(() => {
  const scratch = resolve('target/scratch')
  mkdirSync(scratch, { recursive: true })
  root = mkdtempSync(join(scratch, 'source-size-'))
  execFileSync('git', ['init', '-q'], { cwd: root })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function tracked(path, contents) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, contents)
  execFileSync('git', ['add', '--', path], { cwd: root })
}

const lines = (count) => 'line\n'.repeat(count)
const exception = {
  path: 'src/large.ts',
  max: 5000,
  reason: 'Existing source awaiting a split',
}

test('source size check enforces limits and exceptions', () => {
  tracked('src/large.ts', lines(5000))
  expect(checkSourceSize(root)).toEqual([
    'src/large.ts: 5000 lines (limit: fewer than 5000)',
  ])
  expect(checkSourceSize(root, [exception])).toEqual([])
  tracked('src/large.ts', `${lines(5000)}last line`)
  expect(checkSourceSize(root, [exception])).toEqual([
    'src/large.ts: 5001 lines exceeds exception maximum 5000',
  ])
  tracked('src/large.ts', lines(4999))
  expect(checkSourceSize(root, [exception])).toEqual([
    'src/large.ts: stale exception (4999 lines)',
  ])
  rmSync(join(root, 'src/large.ts'))
  execFileSync('git', ['rm', '-q', '--cached', 'src/large.ts'], { cwd: root })
  expect(checkSourceSize(root, [exception])).toEqual([
    'src/large.ts: stale exception (missing or exempt)',
  ])
})

test('source size check exempts tests, fixtures, declarations and generated files', () => {
  for (const path of [
    'src/large.test.ts',
    'src/large.spec.tsx',
    'test/helper.ts',
    'src/tests/helper.ts',
    'src/fixtures/helper.js',
    'src/types.d.ts',
    'src/generated/output.ts',
    'src/output.generated.ts',
  ])
    tracked(path, lines(5000))
  tracked('src/header.ts', `// @generated\n${lines(5000)}`)
  expect(checkSourceSize(root)).toEqual([])
})
