import assert from 'node:assert/strict'
import {
  type AccountView,
  type SidebarAppearance,
  SidebarFrame,
  SidebarGaugeRow,
  type SidebarTheme,
} from '@cortexkit/opencode-sidebar'
import { testRender } from '@opentui/solid'
import { createSignal } from 'solid-js'
import { firstPart, NOW, secondPart } from './cases.js'
import { appearance, theme } from './render-support.js'

const phase = process.argv[2]
const account: AccountView = {
  id: 'main',
  label: 'main',
  status: { text: 'active', tone: 'success' },
  blocked: false,
  indicatorTone: 'accent',
  hasQuota: true,
  collapsedQuotaText: '5h 60% · 7d 30% left',
  groups: [
    {
      rows: [firstPart, secondPart].map((part, index) => ({
        part,
        pace:
          phase === 'theme' && index === 0
            ? {
                text: '',
                tone: 'error',
                overlay: { kind: 'deficit', percent: 60 },
              }
            : undefined,
      })),
    },
  ],
}
const [prefs, setPrefs] = createSignal(appearance)
const [palette, setPalette] = createSignal<SidebarTheme>(theme)
const [data, setData] = createSignal(account)
const [collapsed, setCollapsed] = createSignal(false)
const [gaugeUsed, setGaugeUsed] = createSignal<number | undefined>(40)
const [warnAt, setWarnAt] = createSignal<number>()
const [errorAt, setErrorAt] = createSignal<number>()
function mountSidebar(
  palette: () => SidebarTheme,
  prefs: () => SidebarAppearance,
  onMount = () => {},
) {
  return testRender(
    () => {
      onMount()
      return (
        <SidebarFrame
          header={{ badge: 'TEST' }}
          accounts={
            phase?.startsWith('gauge') && phase !== 'gauge-parity'
              ? []
              : [data()]
          }
          theme={palette()}
          appearance={prefs()}
          now={NOW}
          showQuota={true}
          collapsed={collapsed()}
          onToggle={() => {}}
          sections={
            phase?.startsWith('gauge')
              ? () => (
                  <SidebarGaugeRow
                    label='ctx'
                    used={gaugeUsed()}
                    value='483K/872K'
                    warnAt={warnAt()}
                    errorAt={errorAt()}
                  />
                )
              : undefined
          }
        />
      )
    },
    { width: 60, height: 20 },
  )
}
let mounts = 0
const view = await mountSidebar(palette, prefs, () => mounts++)
async function snapshot(view: Awaited<ReturnType<typeof mountSidebar>>) {
  for (let pass = 0; pass < 3; pass++) await view.renderOnce()
  return {
    chars: view.captureCharFrame(),
    glyphs: view
      .captureSpans()
      .lines.flatMap((line) =>
        line.spans.flatMap((span) =>
          [...span.text]
            .filter((char) => /[█░▓▒]/u.test(char))
            .map((char) => ({ char, fg: span.fg })),
        ),
      ),
  }
}
async function matchesFresh(label: string) {
  const actual = await snapshot(view)
  const fresh = await mountSidebar(palette, prefs)
  try {
    const expected = await snapshot(fresh)
    assert.equal(actual.chars, expected.chars, `${label}: text`)
    assert.deepEqual(
      actual.glyphs,
      expected.glyphs,
      `${label}: bar foregrounds`,
    )
    assert.equal(mounts, 1, `${label}: live frame must stay on one mount`)
    return actual
  } finally {
    fresh.renderer.destroy()
  }
}
try {
  // Do not settle layout: hosts can paint immediately after mounting the frame.
  await view.renderOnce()
  if (phase === 'gauge-parity') {
    for (const next of [
      appearance,
      {
        ...appearance,
        barWidth: 15,
        barFilledChar: '#',
        barEmptyChar: '.',
        warnThreshold: 30,
      },
    ]) {
      setPrefs(next)
      const actual = await matchesFresh('quota and gauge parity')
      const spans = view.captureSpans().lines.flatMap((line) => line.spans)
      const bar =
        next.barFilledChar.repeat(Math.round(next.barWidth * 0.4)) +
        next.barEmptyChar.repeat(
          next.barWidth - Math.round(next.barWidth * 0.4),
        )
      assert.equal(actual.chars.split(bar).length - 1, 2)
      const bars = spans.filter((span) => span.text.includes(bar))
      assert.equal(bars.length, 2)
      assert.deepEqual(bars[0]?.fg, bars[1]?.fg)
    }
  } else if (phase === 'gauge-theme') {
    for (const [label, next] of [
      ['full theme', theme],
      ['cleared theme', {}],
      ['restored theme', theme],
    ] as const) {
      setPalette(next)
      const actual = await matchesFresh(label)
      assert.equal(actual.glyphs.length, 10)
    }
  } else if (phase === 'gauge-values') {
    for (const [used, expected] of [
      [0, '░░░░░░░░░░ 100% left'],
      [100, '██████████ 0% left'],
      [55, '██████░░░░ 45% left'],
      [-10, '░░░░░░░░░░ 100% left'],
      [110, '██████████ 0% left'],
      [undefined, 'no reading'],
      [Number.NaN, 'no reading'],
      [Number.POSITIVE_INFINITY, 'no reading'],
    ] as const) {
      setGaugeUsed(used)
      const actual = await matchesFresh(`used ${used}`)
      assert.ok(actual.chars.includes(expected), actual.chars)
      if (expected === 'no reading') assert.equal(actual.glyphs.length, 0)
    }
    setGaugeUsed(55)
    setWarnAt(50)
    let actual = await matchesFresh('custom warning')
    assert.ok(
      actual.glyphs.every(
        ({ fg }) => JSON.stringify(fg) === JSON.stringify(theme.warning),
      ),
    )
    setErrorAt(55)
    actual = await matchesFresh('custom error')
    assert.ok(
      actual.glyphs.every(
        ({ fg }) => JSON.stringify(fg) === JSON.stringify(theme.error),
      ),
    )
    setPrefs({
      ...appearance,
      barWidth: 15,
      barFilledChar: '#',
      barEmptyChar: '.',
    })
    assert.ok(
      (await matchesFresh('custom appearance')).chars.includes(
        '########....... 45% left',
      ),
    )
  } else if (phase === 'first-frame') {
    const frame = view.captureCharFrame()
    assert.match(frame, /5h ████░░░░░░ 60% left/, 'first frame lost the 5h bar')
    assert.match(frame, /7d ███████░░░ 30% left/, 'first frame lost the 7d bar')
    assert.match(frame, /60% left\s+4h/)
  } else if (phase === 'appearance') {
    setPrefs({
      barWidth: 15,
      barFilledChar: '#',
      barEmptyChar: '.',
      warnThreshold: 30,
      errorThreshold: 60,
    })
    await view.renderOnce()
    const frame = view.captureCharFrame()
    assert.match(frame, /5h ######\.\.\.\.\.\.\.\.\. 60% left/)
    assert.match(frame, /7d ###########\.\.\.\. 30% left/)
    const spans = view.captureSpans().lines.flatMap((line) => line.spans)
    for (const [text, tone] of [
      ['######.........', 'warning'],
      ['###########....', 'error'],
    ] as const) {
      const bar = spans.find((span) => span.text.includes(text))
      assert.ok(bar, `live appearance lost the ${tone} bar`)
      assert.deepEqual(bar.fg, theme[tone], `live ${tone} threshold colour`)
    }
    assert.doesNotMatch(frame, /█|░/)
  } else if (phase === 'theme') {
    for (const [label, next] of [
      ['full theme', theme],
      ['cleared theme', {}],
      ['restored theme', theme],
    ] as const) {
      setPalette(next)
      const actual = await matchesFresh(label)
      assert.equal(actual.glyphs.length, 20, `${label}: all bar glyphs present`)
      assert.ok(actual.glyphs.some(({ char }) => char === '▓'))
    }
  } else if (phase === 'width') {
    const before = await matchesFresh('width 10')
    assert.equal(before.glyphs.length, 20)
    setPrefs({ ...appearance, barWidth: 40 })
    const after = await matchesFresh('width 40')
    assert.equal(after.glyphs.length, 80)
    assert.notEqual(after.chars, before.chars)
  } else if (phase === 'account') {
    setData({
      ...account,
      hasQuota: false,
      quotaAge: 'checked 1h ago',
      groups: [],
      emptyQuotaText: { expanded: 'checking…', collapsed: 'checking…' },
    })
    const expanded = await snapshot(view)
    assert.ok(expanded.chars.includes('checking…'))
    assert.ok(expanded.chars.includes('checked 1h ago'))
    assert.doesNotMatch(expanded.chars, /60% left/)
    setCollapsed(true)
    assert.ok((await snapshot(view)).chars.includes('checking… ●'))
    setData({ ...account, collapsedQuotaText: '' })
    const emptyText = await snapshot(view)
    assert.ok(emptyText.chars.includes('main'))
    assert.ok(emptyText.chars.includes('●'))
    assert.ok(
      !emptyText.chars.includes('checking') && !emptyText.chars.includes('—'),
    )
    setData({ ...account, collapsedQuotaText: 'live quota text' })
    assert.ok((await snapshot(view)).chars.includes('live quota text ●'))
    assert.equal(mounts, 1)
  } else if (phase === 'refresh') {
    const long = 'a label much too long for the row it stands in, and longer'
    // New objects at every level, as from a plugin that maps its state anew.
    const refreshed = (): AccountView => ({
      ...account,
      label: long,
      groups: [
        {
          rows: [firstPart, secondPart].map((part) => ({
            part: { ...part },
            pace: { text: long.repeat(2), tone: 'warning' },
          })),
        },
      ],
    })
    const drawn: string[] = []
    view.renderer.addPostProcessFn(() => {
      drawn.push(view.captureCharFrame())
    })
    for (const next of [false, true]) {
      setCollapsed(next)
      setData(refreshed())
      const settled = (await snapshot(view)).chars
      assert.ok(settled.includes('…'))
      drawn.length = 0
      setData(refreshed())
      for (let pass = 0; pass < 3; pass++) await view.renderOnce()
      assert.equal(drawn.length, 3)
      for (const frame of drawn) assert.equal(frame, settled)
    }
  } else {
    throw new Error(`Unknown phase: ${phase}`)
  }
} finally {
  view.renderer.destroy()
}
console.log(`sidebar ${phase} frame passed`)
