import { BoxRenderable, TextRenderable, createCliRenderer } from '@opentui/core'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { generateReport } from '../report'
import { runPlan } from '../runner'

interface PlanItem {
  file: string
  release: string
  baseUrl: string
  tests: number
  journeys: number
}

interface RunItem {
  dir: string
  name: string
  recommendation: string
  passed: number
  failed: number
}

const INK = '#f2ece2'
const MUTED = '#a79d8f'
const DIM = '#746b5e'

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

async function loadPlans(root: string): Promise<PlanItem[]> {
  const dirs = [path.join(root, '.qagent', 'plans'), path.join(root, 'spike', 'plans')]
  const items: PlanItem[] = []
  for (const dir of dirs) {
    for (const file of await safeReaddir(dir)) {
      if (!file.endsWith('.json')) continue
      try {
        const full = path.join(dir, file)
        const plan = JSON.parse(await readFile(full, 'utf8')) as {
          release?: { name?: string; baseUrl?: string }
          tests?: unknown[]
          qualityGraph?: { journeys?: unknown[] }
        }
        items.push({
          file: full,
          release: plan.release?.name ?? file,
          baseUrl: plan.release?.baseUrl ?? '',
          tests: plan.tests?.length ?? 0,
          journeys: plan.qualityGraph?.journeys?.length ?? 0,
        })
      } catch {
        // 跳过无法解析的计划
      }
    }
  }
  return items.sort((a, b) => a.release.localeCompare(b.release))
}

async function loadRuns(root: string): Promise<RunItem[]> {
  const dirs = [path.join(root, '.qagent', 'runs'), path.join(root, 'spike', 'runs')]
  const items: RunItem[] = []
  for (const dir of dirs) {
    for (const entry of await safeReaddir(dir)) {
      const reportFile = path.join(dir, entry, 'quality-report.json')
      try {
        await stat(reportFile)
        const report = JSON.parse(await readFile(reportFile, 'utf8')) as {
          recommendation?: string
          results?: Array<{ status?: string }>
        }
        const results = report.results ?? []
        items.push({
          dir: path.join(dir, entry),
          name: entry,
          recommendation: (report.recommendation ?? 'unknown').toUpperCase(),
          passed: results.filter((r) => r.status === 'pass').length,
          failed: results.filter((r) => r.status === 'fail').length,
        })
      } catch {
        // 没有报告的运行目录跳过
      }
    }
  }
  return items.sort((a, b) => b.name.localeCompare(a.name))
}

function formatPlan(plan: PlanItem, index: number, selected: boolean): string {
  const marker = selected ? '›' : ' '
  const title = plan.release.length > 24 ? `${plan.release.slice(0, 23)}…` : plan.release
  return `${marker} ${String(index + 1).padStart(2, ' ')}  ${title}`
}

export async function runTui(root: string): Promise<void> {
  let plans = await loadPlans(root)
  let runs = await loadRuns(root)
  let selected = 0
  let status = plans.length === 0 ? '没有找到计划：在 .qagent/plans/ 放一份 plan JSON' : ''
  let busy = false
  let elapsed = 0

  const renderer = await createCliRenderer({ exitOnCtrlC: true })

  const header = new TextRenderable(renderer, {
    id: 'header',
    content: '  QAgent  ·  Release QA Owner',
    fg: INK,
    bg: '#1b1814',
  })

  const planList = new TextRenderable(renderer, { id: 'plans', content: '', fg: INK })
  const detail = new TextRenderable(renderer, { id: 'detail', content: '', fg: MUTED })
  const footer = new TextRenderable(renderer, {
    id: 'footer',
    content: '  ↑/↓ 选择    r 运行    q 退出',
    fg: DIM,
  })

  const headerBox = new BoxRenderable(renderer, {
    height: 3,
    border: true,
    borderColor: '#342f27',
    title: ' QAGENT ',
    titleAlignment: 'left',
  })
  headerBox.add(header)

  const leftBox = new BoxRenderable(renderer, {
    width: 38,
    border: true,
    borderColor: '#342f27',
    title: ' PLANS ',
    padding: 1,
  })
  leftBox.add(planList)

  const rightBox = new BoxRenderable(renderer, {
    flexGrow: 1,
    border: true,
    borderColor: '#342f27',
    title: ' RELEASE ',
    padding: 1,
  })
  rightBox.add(detail)

  const body = new BoxRenderable(renderer, { flexGrow: 1, flexDirection: 'row', gap: 1 })
  body.add(leftBox)
  body.add(rightBox)

  const footerBox = new BoxRenderable(renderer, { height: 3, border: true, borderColor: '#342f27' })
  footerBox.add(footer)

  const layout = new BoxRenderable(renderer, { flexDirection: 'column', width: '100%', height: '100%' })
  layout.add(headerBox)
  layout.add(body)
  layout.add(footerBox)
  renderer.root.add(layout)

  const paint = (): void => {
    planList.content =
      plans.length === 0
        ? ' (空)'
        : plans.map((plan, index) => formatPlan(plan, index, index === selected)).join('\n')

    const plan = plans[selected]
    if (!plan) {
      detail.content = '\n 没有计划。\n\n 把 plan JSON 放到 .qagent/plans/ 后重启。'
      return
    }

    const latest = runs.find((run) => run.name.startsWith(plan.release)) ?? runs[0]
    const lines: string[] = []
    lines.push(` ${plan.release}`)
    lines.push(` ${plan.baseUrl}`)
    lines.push('')
    lines.push(` 旅程      ${plan.journeys}`)
    lines.push(` 测试      ${plan.tests}`)
    lines.push(` 计划      ${plan.file.replace(root + '/', '')}`)
    lines.push('')
    if (latest) {
      lines.push(` 最近运行  ${latest.name}`)
      lines.push(` 结论      ${latest.recommendation}   ${latest.passed} passed / ${latest.failed} failed`)
    } else {
      lines.push(' 最近运行  还没有')
    }
    if (status) {
      lines.push('')
      lines.push(` ${status}`)
    }
    detail.content = lines.join('\n')
  }

  paint()

  let ticker: ReturnType<typeof setInterval> | undefined

  const runSelected = async (): Promise<void> => {
    const plan = plans[selected]
    if (!plan || busy) return
    busy = true
    elapsed = 0
    status = `运行中… ${plan.release}`
    paint()
    ticker = setInterval(() => {
      elapsed += 1
      const plan2 = plans[selected]
      if (!plan2) return
      detail.content = ` ${plan2.release}\n\n 运行中… ${elapsed}s\n\n 正在执行 ${plan2.tests} 条测试`
    }, 1000)

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const outDir = path.join(root, '.qagent', 'runs', stamp)
    try {
      const result = await runPlan(plan.file, outDir)
      await generateReport(outDir)
      runs = await loadRuns(root)
      const failed = result.tests.filter((test) => test.status === 'fail').length
      status = `完成：${result.tests.length} 条，失败 ${failed} 条`
    } catch (error) {
      status = `运行失败：${error instanceof Error ? error.message : String(error)}`
    } finally {
      if (ticker) clearInterval(ticker)
      busy = false
      paint()
    }
  }

  renderer.keyInput.on('keypress', (key) => {
    if (key.name === 'q' || key.name === 'escape') {
      renderer.destroy()
      process.exit(0)
    }
    if (busy) return
    if (key.name === 'up' || key.name === 'k') {
      selected = Math.max(0, selected - 1)
      paint()
    }
    if (key.name === 'down' || key.name === 'j') {
      selected = Math.min(plans.length - 1, selected + 1)
      paint()
    }
    if (key.name === 'r') {
      void runSelected()
    }
  })
}
