import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadPlan } from './plan'
import type {
  Confidence,
  Defect,
  Plan,
  Priority,
  QualityReport,
  Recommendation,
  ReportWarning,
  RunResult,
  Severity,
  Step,
  Target,
  TestResult,
} from './types'

export interface ReportPaths {
  markdown: string
  html: string
  json: string
}

function targetLabel(target: Target): string {
  if (target.testId) return `[data-testid="${target.testId}"]`
  if (target.role && target.name) return `role=${target.role} name="${target.name}"`
  if (target.role) return `role=${target.role}`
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
    default: {
      const exhaustive: never = step
      return JSON.stringify(exhaustive)
    }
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

function severityOf(result: TestResult): Severity {
  if (result.failureType !== 'product_bug') return 'low'
  if (result.pageErrors.length > 0 || result.httpErrors.some((line) => /^5\d\d /.test(line))) {
    return 'high'
  }
  return result.priority === 'P0' || result.priority === 'P1' ? 'high' : 'medium'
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
  if (result.consoleErrors[0]) parts.push(`console.error：${result.consoleErrors[0]}`)
  if (result.httpErrors[0]) parts.push(`HTTP：${result.httpErrors[0]}`)
  return parts.join('；') || '未知错误'
}

function emptyResult(test: { id: string; journey: string; priority: Priority; contract: string }): TestResult {
  return {
    id: test.id,
    journey: test.journey,
    priority: test.priority,
    contract: test.contract,
    status: 'unverified',
    durationMs: 0,
    error: '未执行：本次运行没有产出结果',
    evidence: [],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  }
}

function decide(
  results: TestResult[],
  criticalMissing: string[],
  nonCriticalMissing: string[],
): { recommendation: Recommendation; confidence: Confidence } {
  const failed = results.filter((result) => result.status === 'fail')
  const productFailures = failed.filter((result) => result.failureType === 'product_bug')
  const nonProductFailures = failed.filter((result) => result.failureType !== 'product_bug')
  const p0p1ProductFailure = productFailures.some(
    (result) => result.priority === 'P0' || result.priority === 'P1',
  )

  if (p0p1ProductFailure) return { recommendation: 'block', confidence: 'low' }
  if (
    results.length === 0
    || criticalMissing.length > 0
    || nonProductFailures.length > 0
    || results.some((result) => result.status === 'unverified')
  ) {
    return { recommendation: 'needs_human', confidence: 'low' }
  }
  if (productFailures.length > 0 || nonCriticalMissing.length > 0) {
    return { recommendation: 'ship_with_risk', confidence: 'medium' }
  }
  return { recommendation: 'ship', confidence: 'high' }
}

export function buildReport(plan: Plan, run: RunResult): QualityReport {
  const scope = plan.release.journeys.length > 0
    ? plan.release.journeys
    : [...new Set(plan.tests.map((test) => test.journey))]
  const byId = new Map(
    run.tests.map((result) => [
      result.id,
      { ...result, httpErrors: result.httpErrors ?? [] },
    ]),
  )
  const results = plan.tests.map((test) => byId.get(test.id) ?? emptyResult(test))
  const executed = new Set(
    results.filter((result) => result.status !== 'unverified').map((result) => result.journey),
  )
  const missing = scope.filter((journey) => !executed.has(journey))
  const journeyById = new Map(plan.qualityGraph.journeys.map((journey) => [journey.id, journey]))
  const isCritical = (id: string): boolean => {
    const criticality = journeyById.get(id)?.criticality ?? 'P1'
    return criticality === 'P0' || criticality === 'P1'
  }
  const criticalMissing = missing.filter(isCritical)
  const nonCriticalMissing = missing.filter((journey) => !isCritical(journey))

  const failed = results.filter((result) => result.status === 'fail')
  const testById = new Map(plan.tests.map((test) => [test.id, test]))
  const defects: Defect[] = failed.map((result, index) => {
    const test = testById.get(result.id)
    return {
      id: `BUG-${String(index + 1).padStart(3, '0')}`,
      severity: severityOf(result),
      priority: result.priority,
      title: result.contract,
      repro: test?.steps.map(stepLabel) ?? [],
      expected: result.contract,
      actual: summarizeActual(result),
      suspectedArea: result.journey,
      failureType: result.failureType ?? 'test_issue',
      evidence: result.evidence,
    }
  })

  const warnings: ReportWarning[] = results
    .filter((result) =>
      result.status === 'pass' && (result.consoleErrors.length > 0 || result.httpErrors.length > 0),
    )
    .map((result) => ({
      id: result.id,
      contract: result.contract,
      messages: [...result.consoleErrors, ...result.httpErrors],
    }))

  const knownGaps = [
    'API 未覆盖：计划中没有接口断言',
    '未采集 git commit / 成本数据',
    '性能、安全、可访问性未做深度检查',
    'Flaky 未测量：当前只跑一次',
  ]
  if (missing.length > 0) {
    const names = missing.map((id) => journeyById.get(id)?.name ?? id)
    knownGaps.push(`未执行的旅程：${names.join('、')}`)
  }
  const hasMobileViewport = plan.tests.some((test) =>
    test.steps.some((step) => step.action === 'setViewport' && step.width <= 500),
  )
  if (!hasMobileViewport) knownGaps.push('移动端视口未覆盖')

  const { recommendation, confidence } = decide(results, criticalMissing, nonCriticalMissing)
  const coveredJourneys = scope.filter((journey) => executed.has(journey)).length

  return {
    schemaVersion: '0.2',
    release: {
      name: plan.release.name,
      baseUrl: plan.release.baseUrl,
      startedAt: run.startedAt,
      durationMs: run.durationMs,
    },
    scope: {
      tests: plan.tests.length,
      journeys: scope,
    },
    riskMap: plan.qualityGraph.risks,
    testPlan: plan.tests.map((test) => ({
      id: test.id,
      type: 'ui',
      priority: test.priority,
      contract: test.contract,
      journey: test.journey,
    })),
    results,
    defects,
    warnings,
    coverage: {
      journeys: coveredJourneys,
      journeysTotal: scope.length,
      changedAreas: null,
      apis: 0,
      flakyRate: null,
    },
    confidence,
    recommendation,
    knownGaps,
    evidence: results.flatMap((result) => result.evidence),
  }
}

function mdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

function renderMarkdown(report: QualityReport): string {
  const lines: string[] = []
  lines.push('# Release Quality Report')
  lines.push('')
  lines.push(`**Recommendation: ${recommendationLabel(report.recommendation)}**`)
  lines.push('')
  lines.push('## Release')
  lines.push('')
  lines.push('| 项 | 值 |')
  lines.push('|---|---|')
  lines.push(`| Release | ${mdCell(report.release.name)} |`)
  lines.push(`| Environment | ${mdCell(report.release.baseUrl)} |`)
  lines.push(`| Started | ${report.release.startedAt} |`)
  lines.push(`| Duration | ${(report.release.durationMs / 1000).toFixed(1)}s |`)
  lines.push(`| Tests | ${report.results.length}（失败 ${report.defects.length}） |`)
  lines.push(`| Confidence | ${report.confidence} |`)
  lines.push('')

  lines.push('## Scope')
  lines.push('')
  lines.push(`- 旅程：${report.scope.journeys.join('、') || '（未声明）'}`)
  lines.push(`- 测试：${report.scope.tests}`)
  lines.push('- 变更区域：未测量')
  lines.push('')

  lines.push('## Risk Map')
  lines.push('')
  lines.push('| 区域 | 分数 | 原因 |')
  lines.push('|---|---|---|')
  for (const risk of report.riskMap) {
    lines.push(`| ${mdCell(risk.area)} | ${risk.score.toFixed(2)} | ${mdCell(risk.reasons.join('、'))} |`)
  }
  lines.push('')

  lines.push('## Test Plan')
  lines.push('')
  lines.push('| ID | Journey | Priority | Contract |')
  lines.push('|---|---|---|---|')
  for (const test of report.testPlan) {
    lines.push(`| ${test.id} | ${mdCell(test.journey)} | ${test.priority} | ${mdCell(test.contract)} |`)
  }
  lines.push('')

  lines.push('## Execution')
  lines.push('')
  lines.push('| ID | Journey | Priority | Status | Contract | Evidence |')
  lines.push('|---|---|---|---|---|---|')
  for (const result of report.results) {
    lines.push(
      `| ${result.id} | ${mdCell(result.journey)} | ${result.priority} | ${result.status} | ${mdCell(result.contract)} | ${result.evidence.join('<br>')} |`,
    )
  }
  lines.push('')

  lines.push('## Warnings')
  lines.push('')
  if (report.warnings.length === 0) {
    lines.push('无。')
  } else {
    for (const warning of report.warnings) {
      lines.push(`- ${warning.id} · ${warning.contract}：${warning.messages.join('；')}`)
    }
  }
  lines.push('')

  lines.push('## Defects')
  lines.push('')
  if (report.defects.length === 0) {
    lines.push('没有发现缺陷。')
  } else {
    for (const defect of report.defects) {
      lines.push(`### ${defect.id} · ${defect.priority} / ${defect.severity} · ${defect.title}`)
      lines.push('')
      lines.push(`- 类型：${defect.failureType}`)
      lines.push(`- 优先级：${defect.priority}`)
      lines.push(`- 严重度：${defect.severity}`)
      lines.push(`- 复现：${defect.repro.join(' → ')}`)
      lines.push(`- 预期：${defect.expected}`)
      lines.push(`- 实际：${defect.actual}`)
      lines.push(`- 证据：${defect.evidence.join('、')}`)
      lines.push('')
    }
  }

  lines.push('## Exploratory Findings')
  lines.push('')
  lines.push('回归模式：本次未执行探索发现。')
  lines.push('')

  lines.push('## Coverage')
  lines.push('')
  lines.push(`- 核心旅程：${report.coverage.journeys}/${report.coverage.journeysTotal}`)
  lines.push('- 变更区域：未测量')
  lines.push(`- API：${report.coverage.apis === null ? '未测量' : `${report.coverage.apis}%`}`)
  lines.push('- Flaky：未测量')
  lines.push('')

  lines.push('## Confidence')
  lines.push('')
  lines.push(report.confidence)
  lines.push('')

  lines.push('## Known Gaps')
  lines.push('')
  for (const gap of report.knownGaps) lines.push(`- ${gap}`)
  lines.push('')

  lines.push('## Evidence Index')
  lines.push('')
  for (const item of report.evidence) lines.push(`- ${item}`)
  lines.push('')

  return `${lines.join('\n')}\n`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderHtml(report: QualityReport): string {
  const defects = report.defects.length === 0
    ? '<p class="muted">没有发现缺陷。</p>'
    : report.defects.map((defect) => `
      <article class="defect">
        <h3>${defect.id} · ${defect.priority} / ${defect.severity} · ${escapeHtml(defect.title)}</h3>
        <dl>
          <dt>类型</dt><dd>${defect.failureType}</dd>
          <dt>优先级</dt><dd>${defect.priority}</dd>
          <dt>严重度</dt><dd>${defect.severity}</dd>
          <dt>复现</dt><dd>${defect.repro.map(escapeHtml).join(' → ')}</dd>
          <dt>预期</dt><dd>${escapeHtml(defect.expected)}</dd>
          <dt>实际</dt><dd>${escapeHtml(defect.actual)}</dd>
          <dt>证据</dt><dd>${defect.evidence.map(escapeHtml).join('<br>')}</dd>
        </dl>
      </article>`).join('')

  const warnings = report.warnings.length === 0
    ? '<p class="muted">无。</p>'
    : `<ul>${report.warnings.map((warning) =>
        `<li><strong>${warning.id}</strong> · ${escapeHtml(warning.contract)}：${escapeHtml(warning.messages.join('；'))}</li>`,
      ).join('')}</ul>`

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>QAgent · ${escapeHtml(report.release.name)}</title>
  <style>
    :root { --paper: #f6f1e7; --ink: #1c1915; --muted: #746b5e; --line: #d9d0c2; --accent: #d84a21; --ok: #2f7d4f; --bad: #a52a1a; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.6 ui-sans-serif, -apple-system, "Segoe UI", sans-serif; }
    main { max-width: 980px; margin: 0 auto; padding: 40px 24px 64px; }
    h1 { margin: 0 0 8px; font-size: 30px; letter-spacing: -0.02em; }
    h2 { margin: 36px 0 12px; font-size: 19px; border-bottom: 1px solid var(--line); padding-bottom: 6px; }
    h3 { margin: 0 0 10px; font-size: 16px; }
    .badge { display: inline-block; margin: 8px 0 20px; padding: 4px 10px; border: 1px solid currentColor; border-radius: 999px; font: 600 12px/1.4 ui-monospace, monospace; letter-spacing: 0.06em; }
    .badge.block { color: var(--bad); }
    .badge.needs_human { color: var(--accent); }
    .badge.ship { color: var(--ok); }
    .badge.ship_with_risk { color: var(--accent); }
    .muted { color: var(--muted); }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; vertical-align: top; padding: 7px 8px; border-bottom: 1px solid var(--line); }
    th { color: var(--muted); font-weight: 600; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .defect { border: 1px solid var(--line); padding: 16px; margin: 12px 0; background: #fffaf1; }
    dl { display: grid; grid-template-columns: 72px 1fr; gap: 6px 12px; margin: 0; }
    dt { color: var(--muted); }
    dd { margin: 0; }
    footer { margin-top: 40px; color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
<main>
  <h1>Release Quality Report</h1>
  <div class="badge ${report.recommendation}">${recommendationLabel(report.recommendation)}</div>
  <table>
    <tr><th>Release</th><td>${escapeHtml(report.release.name)}</td></tr>
    <tr><th>Environment</th><td>${escapeHtml(report.release.baseUrl)}</td></tr>
    <tr><th>Started</th><td>${escapeHtml(report.release.startedAt)}</td></tr>
    <tr><th>Duration</th><td>${(report.release.durationMs / 1000).toFixed(1)}s</td></tr>
    <tr><th>Tests</th><td>${report.results.length}（失败 ${report.defects.length}）</td></tr>
    <tr><th>Confidence</th><td>${report.confidence}</td></tr>
  </table>

  <h2>Scope</h2>
  <p>旅程：${escapeHtml(report.scope.journeys.join('、') || '（未声明）')}<br>测试：${report.scope.tests}<br>变更区域：未测量</p>

  <h2>Risk Map</h2>
  <table>
    <thead><tr><th>区域</th><th>分数</th><th>原因</th></tr></thead>
    <tbody>${report.riskMap.map((risk) =>
      `<tr><td>${escapeHtml(risk.area)}</td><td>${risk.score.toFixed(2)}</td><td>${escapeHtml(risk.reasons.join('、'))}</td></tr>`,
    ).join('')}</tbody>
  </table>

  <h2>Test Plan</h2>
  <table>
    <thead><tr><th>ID</th><th>Journey</th><th>Priority</th><th>Contract</th></tr></thead>
    <tbody>${report.testPlan.map((test) =>
      `<tr><td>${test.id}</td><td>${escapeHtml(test.journey)}</td><td>${test.priority}</td><td>${escapeHtml(test.contract)}</td></tr>`,
    ).join('')}</tbody>
  </table>

  <h2>Execution</h2>
  <table>
    <thead><tr><th>ID</th><th>Journey</th><th>Priority</th><th>Status</th><th>Contract</th><th>Evidence</th></tr></thead>
    <tbody>${report.results.map((result) =>
      `<tr><td>${result.id}</td><td>${escapeHtml(result.journey)}</td><td>${result.priority}</td><td>${result.status}</td><td>${escapeHtml(result.contract)}</td><td>${result.evidence.map(escapeHtml).join('<br>')}</td></tr>`,
    ).join('')}</tbody>
  </table>

  <h2>Warnings</h2>
  ${warnings}

  <h2>Defects</h2>
  ${defects}

  <h2>Exploratory Findings</h2>
  <p class="muted">回归模式：本次未执行探索发现。</p>

  <h2>Coverage</h2>
  <p>核心旅程：${report.coverage.journeys}/${report.coverage.journeysTotal}<br>变更区域：未测量<br>API：${report.coverage.apis === null ? '未测量' : `${report.coverage.apis}%`}<br>Flaky：未测量</p>

  <h2>Known Gaps</h2>
  <ul>${report.knownGaps.map((gap) => `<li>${escapeHtml(gap)}</li>`).join('')}</ul>

  <h2>Evidence Index</h2>
  <ul>${report.evidence.map((item) => `<li><code>${escapeHtml(item)}</code></li>`).join('')}</ul>

  <footer>QAgent · ${escapeHtml(report.release.name)} · ${escapeHtml(report.release.startedAt)}</footer>
</main>
</body>
</html>
`
}

export async function generateReport(runDir: string): Promise<ReportPaths> {
  const plan = await loadPlan(path.join(runDir, 'plan.json'))
  const run = JSON.parse(
    await readFile(path.join(runDir, 'results.json'), 'utf8'),
  ) as RunResult
  const report = buildReport(plan, run)

  const json = path.join(runDir, 'quality-report.json')
  const markdown = path.join(runDir, 'quality-report.md')
  const html = path.join(runDir, 'quality-report.html')

  await writeFile(json, JSON.stringify(report, null, 2))
  await writeFile(markdown, renderMarkdown(report))
  await writeFile(html, renderHtml(report))

  return { markdown, html, json }
}
