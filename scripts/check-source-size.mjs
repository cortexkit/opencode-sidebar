import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const limit = 5000
// Each exception must include its path, current maximum line count, and reason.
const exceptions = []

function exempt(path, contents) {
  // Test helpers live under test/ (including test/frame/); also exclude common
  // test, fixture and generated directories and test/spec filename suffixes.
  return (
    /(^|\/)(test|tests|__tests__|fixture|fixtures|__fixtures__|generated|__generated__)(\/|$)/.test(
      path,
    ) ||
    /\.(test|spec)\.[^.]+$/.test(path) ||
    /\.d\.ts$/.test(path) ||
    /\.(generated|gen)\.[^.]+$/.test(path) ||
    /^\s*(?:\/\/|\/\*|\*)\s*(?:@generated\b|(?:this file (?:is|was) )?(?:automatically )?generated\b)/i.test(
      contents,
    )
  )
}

export function checkSourceSize(root, allowed = exceptions) {
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
  const remaining = new Map(allowed.map((entry) => [entry.path, entry]))
  const errors = []

  for (const path of paths) {
    if (!/\.(ts|tsx|mts|mjs|js|cjs)$/.test(path)) continue
    const contents = readFileSync(resolve(root, path), 'utf8')
    if (exempt(path, contents)) continue
    const count =
      contents === ''
        ? 0
        : contents.split('\n').length - (contents.endsWith('\n') ? 1 : 0)
    const entry = remaining.get(path)
    if (entry) {
      remaining.delete(path)
      if (count < limit)
        errors.push(`${path}: stale exception (${count} lines)`)
      else if (count > entry.max)
        errors.push(
          `${path}: ${count} lines exceeds exception maximum ${entry.max}`,
        )
    } else if (count >= limit) {
      errors.push(`${path}: ${count} lines (limit: fewer than ${limit})`)
    }
  }
  for (const path of remaining.keys())
    errors.push(`${path}: stale exception (missing or exempt)`)
  return errors
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const errors = checkSourceSize(process.cwd())
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else {
    console.log('Source file sizes OK')
  }
}
