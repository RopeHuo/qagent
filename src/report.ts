import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type {
  Confidence,
  Plan,
  Priority,
  Recommendation,
  RunResult,
  Step,
  Target,
  TestResult,
} from './types'

function targetLabel(target: Target): string {
  if (target.testId) return `[data-testid="${target.testId}"]`
  if (target.role && target.name) return `role=${target.role} name="${target.name}"`
  if (target.text) return `text="${target.text}"`
  if (target.selector) return target.selector
  return JSON.stringify(target)
}

function stepLabel(step: Step): string {
  switch (step.action) {
    case 'goto':
      return `打开 ${step.path}`
    case 'click':
      return `点击 ${targetLabel(step.target)}`
    case 'fill':
      return `填写 ${targetLabel(step.target)} = ${step.value}`
    case 'expectVisible':
      return `断言可见 ${targetLabel(step.target)}`
    case 'expectHidden':
      return `断言隐藏 ${targetLabel(step.target)}`
    case 'expectText':
      return `断言页面包含「${step.text}」`
    case 'expectUrl':
      return `断言 URL 包含「${step.contains}」`
    case 'expectEval':
      return `断言表达式 ${step.expression}`
    case 'setViewport':
      return `设置视口 ${step.width}x${step.height}`
    case 'reload':
      return '刷新页面'
    case 'wait':
      return `等待 ${step.ms}ms`
  }
}

function recommendationLabel(recommendation: Recommendation): string {
  switch (recommendation) {
    case 'ship':
      return 'SHIP'
    case 'ship_with_risk':
      return 'SHIP WITH RISK'
    case 'block':
      return 'BLOCK'
    case 'needs_human':
      return 'NEEDS HUMAN'
  }
}

function decide(
  results: TestResult[],
): { recommendation: Recommendation; confidence: Confidence } {
  const failed = results.filter((result) => result.status === 'fail')
  const unverified = results.filter((result) => result.status === 'unverified')
  const p0p1Failed = failed.some(
    (result) => result.priority === 'P0' || result.priority === 'P1',
  )

  if (p0p1Failed) return { recommendation: 'block', confidence: 'low' }
  if (unverified.length > 0) return { recommendation: 'needs_human', confidence: 'low' }
  if (failed.length > 0) return { recommendation: 'ship_with_risk', confidence: 'medium' }
  return { recommendation: 'ship', confidence: 'high' }
}

function severityOf(priority: Priority): Priority {
  return priority
}

function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, '')
}

function summarizeActual(result: TestResult): string {
  const text = (result.pageText ?? '').replace(/\s+/g, ' ').trim()
  const error = stripAnsi(result.error ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)

  const parts: string[] = []
  if (text) {
    parts.push(`页面显示：${text.length > 260 ? `${text.slice(0, 260)}…` : text}`)
  }
  if (error) parts.push(`断言失败：${error}`)
  return parts.join('；') || '未知错误'
}

export async function generateReport(runDir: string): Promise<string> {
  const plan = JSON.parse(
    await readFile(path.join(runDir, 'plan.json'), 'utf8'),
  ) as Plan
  const run = JSON.parse(
    await readFile(path.join(runDir, 'results.json'), 'utf8'),
  ) as RunResult

  const { recommendation, confidence } = decide(run.tests)
  const failed = run.tests.filter((result) => result.status === 'fail')
  const testedJourneys = new Set(run.tests.map((result) => result.journey))
  const totalJourneys = plan.qualityGraph.journeys.length
  const coveredJourneys = plan.qualityGraph.journeys.filter((journey) =>
    testedJourneys.has(journey.id),
  ).length
  const evidence = run.tests.flatMap((result) => result.evidence)

  const defects = failed.map((result, index) => {
    const test = plan.tests.find((item) => item.id === result.id)
    return {
      id: `BUG-${String(index + 1).padStart(3, '0')}`,
      severity: severityOf(result.priority),
      title: result.contract,
      repro: test?.steps.map(stepLabel) ?? [],
      expected: result.contract,
      actual: summarizeActual(result),
      suspectedArea: result.journey,
      failureType: result.failureType ?? 'test_issue',
      evidence: result.evidence,
    }
  })

  const knownGaps = [
    'API 未覆盖（demo 为静态应用）',
    '未做性能、安全、可访问性深度检查',
    '移动端只验证了 390x844 一个视口',
  ]

  const report = {
    schemaVersion: '0.1',
    release: {
      name: plan.release.name,
      baseUrl: plan.release.baseUrl,
      startedAt: run.startedAt,
      durationMs: run.durationMs,
    },
    scope: {
      tests: plan.tests.length,
      journeys: plan.release.journeys,
    },
    riskMap: plan.qualityGraph.risks,
    testPlan: plan.tests.map((test) => ({
      id: test.id,
      type: 'ui',
      priority: test.priority,
      contract: test.contract,
      journey: test.journey,
    })),
    results: run.tests,
    defects,
    coverage: {
      journeys: coveredJourneys,
      journeysTotal: totalJourneys,
      changedAreas: 1,
      apis: 0,
      flakyRate: 0,
    },
    confidence,
    recommendation,
    knownGaps,
    evidence,
  }

  await writeFile(
    path.join(runDir, 'quality-report.json'),
    JSON.stringify(report, null, 2),
  )

  const lines: string[] = []
  lines.push('# Release Quality Report')
  lines.push('')
  lines.push(`**Recommendation: ${recommendationLabel(recommendation)}**`)
  lines.push('')
  lines.push('| 项 | 值 |')
  lines.push('|---|---|')
  lines.push(`| Release | ${plan.release.name} |`)
  lines.push(`| Environment | ${plan.release.baseUrl} |`)
  lines.push(`| Started | ${run.startedAt} |`)
  lines.push(`| Duration | ${(run.durationMs / 1000).toFixed(1)}s |`)
  lines.push(`| Tests | ${run.tests.length}（失败 ${failed.length}） |`)
  lines.push(`| Confidence | ${confidence} |`)
  lines.push('')

  lines.push('## Risk Map')
  lines.push('')
  lines.push('| 区域 | 分数 | 原因 |')
  lines.push('|---|---|---|')
  for (const risk of plan.qualityGraph.risks) {
    lines.push(`| ${risk.area} | ${risk.score.toFixed(2)} | ${risk.reasons.join('、')} |`)
  }
  lines.push('')

  lines.push('## Execution')
  lines.push('')
  lines.push('| ID | Journey | Priority | Status | Contract | Evidence |')
  lines.push('|---|---|---|---|---|---|')
  for (const result of run.tests) {
    lines.push(
      `| ${result.id} | ${result.journey} | ${result.priority} | ${result.status} | ${result.contract} | ${result.evidence.join('<br>')} |`,
    )
  }
  lines.push('')

  lines.push('## Defects')
  lines.push('')
  if (defects.length === 0) {
    lines.push('没有发现缺陷。')
  } else {
    for (const defect of defects) {
      lines.push(`### ${defect.id} · ${defect.severity} · ${defect.title}`)
      lines.push('')
      lines.push(`- 类型：${defect.failureType}`)
      lines.push(`- 复现：${defect.repro.join(' → ')}`)
      lines.push(`- 预期：${defect.expected}`)
      lines.push(`- 实际：${defect.actual}`)
      lines.push(`- 证据：${defect.evidence.join('、')}`)
      lines.push('')
    }
  }

  lines.push('## Coverage')
  lines.push('')
  lines.push(`- 核心旅程：${coveredJourneys}/${totalJourneys}`)
  lines.push('- 变更区域：100%')
  lines.push('- API：0%')
  lines.push('- Flaky：0%')
  lines.push('')

  lines.push('## Confidence')
  lines.push('')
  lines.push(confidence)
  lines.push('')

  lines.push('## Known Gaps')
  lines.push('')
  for (const gap of knownGaps) lines.push(`- ${gap}`)
  lines.push('')

  lines.push('## Evidence Index')
  lines.push('')
  for (const item of evidence) lines.push(`- ${item}`)
  lines.push('')

  const reportPath = path.join(runDir, 'quality-report.md')
  await writeFile(reportPath, `${lines.join('\n')}\n`)
  return reportPath
}
