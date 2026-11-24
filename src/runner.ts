import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core'
import { loadPlan } from './plan'
import type {
  FailureType,
  RunResult,
  Step,
  Target,
  TestCase,
  TestResult,
} from './types'

const DEFAULT_TIMEOUT = 5_000

function targetLocator(page: Page, target: Target): Locator {
  if (target.testId) return page.getByTestId(target.testId)
  if (target.role) {
    return page.getByRole(
      target.role as Parameters<Page['getByRole']>[0],
      target.name ? { name: target.name } : undefined,
    )
  }
  if (target.text) return page.getByText(target.text).first()
  if (target.selector) return page.locator(target.selector)
  throw new Error(`Invalid target: ${JSON.stringify(target)}`)
}

async function runStep(page: Page, baseUrl: string, step: Step): Promise<void> {
  switch (step.action) {
    case 'goto': {
      const url = new URL(step.path, baseUrl).toString()
      await page.goto(url, { waitUntil: 'load', timeout: 15_000 })
      break
    }
    case 'click':
      await targetLocator(page, step.target).click({ timeout: DEFAULT_TIMEOUT })
      break
    case 'fill':
      await targetLocator(page, step.target).fill(step.value, { timeout: DEFAULT_TIMEOUT })
      break
    case 'expectVisible':
      await targetLocator(page, step.target).waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT })
      break
    case 'expectHidden':
      await targetLocator(page, step.target).waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT })
      break
    case 'expectText':
      await page.waitForFunction(
        (text: string) => document.body.innerText.includes(text),
        step.text,
        { timeout: DEFAULT_TIMEOUT },
      )
      break
    case 'expectUrl':
      await page.waitForFunction(
        (contains: string) => location.href.includes(contains),
        step.contains,
        { timeout: DEFAULT_TIMEOUT },
      )
      break
    case 'expectEval':
      await page.waitForFunction(step.expression, undefined, { timeout: DEFAULT_TIMEOUT })
      break
    case 'setViewport':
      await page.setViewportSize({ width: step.width, height: step.height })
      break
    case 'reload':
      await page.reload({ waitUntil: 'load' })
      break
    case 'wait':
      await page.waitForTimeout(step.ms)
      break
    default: {
      const exhaustive: never = step
      throw new Error(`Unsupported step: ${JSON.stringify(exhaustive)}`)
    }
  }
}

function isAssertion(step: Step | undefined): boolean {
  return step?.action === 'expectVisible'
    || step?.action === 'expectHidden'
    || step?.action === 'expectText'
    || step?.action === 'expectUrl'
    || step?.action === 'expectEval'
}

function classifyFailure(
  error: Error,
  failedStep: Step | undefined,
  pageErrors: string[],
  failedRequests: string[],
  httpErrors: string[],
): FailureType {
  const message = `${error.name}: ${error.message}`
  if (/ECONNREFUSED|ERR_CONNECTION|net::ERR|goto.*Timeout/i.test(message)) {
    return 'environment_issue'
  }
  if (pageErrors.length > 0) return 'product_bug'
  if (httpErrors.some((line) => /^5\d\d /.test(line))) return 'product_bug'
  if (failedRequests.length > 0) return 'environment_issue'
  if (isAssertion(failedStep)) return 'product_bug'
  return 'test_issue'
}

async function runTest(
  browser: Browser,
  baseUrl: string,
  outDir: string,
  test: TestCase,
): Promise<TestResult> {
  const started = Date.now()
  const evidenceDir = path.join(outDir, 'evidence', test.id)
  await mkdir(evidenceDir, { recursive: true })

  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const failedRequests: string[] = []
  const httpErrors: string[] = []

  const context = await browser.newContext({ viewport: { width: 1_280, height: 800 } })
  await context.tracing.start({ screenshots: true, snapshots: true })
  const page = await context.newPage()

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('requestfailed', (request) => {
    failedRequests.push(
      `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`.trim(),
    )
  })
  page.on('response', (response) => {
    const type = response.request().resourceType()
    if ((type === 'xhr' || type === 'fetch') && response.status() >= 400) {
      httpErrors.push(
        `${response.status()} ${response.request().method()} ${response.url()}`,
      )
    }
  })

  let error: Error | undefined
  let failedStep: Step | undefined
  try {
    for (const step of test.steps) {
      failedStep = step
      await runStep(page, baseUrl, step)
    }
  } catch (caught) {
    error = caught instanceof Error ? caught : new Error(String(caught))
  }

  // Let late console/response events land before deciding pass/fail.
  await page.waitForLoadState('networkidle', { timeout: 1_500 }).catch(() => undefined)

  const serverFailure = httpErrors.find((line) => /^5\d\d /.test(line))
  const failure = error
    ?? (pageErrors[0] ? new Error(`页面未捕获异常: ${pageErrors[0]}`) : undefined)
    ?? (serverFailure ? new Error(`接口错误: ${serverFailure}`) : undefined)

  let pageText = ''
  try {
    pageText = await page.locator('body').innerText()
  } catch {
    // Page text is best-effort.
  }

  const evidence: string[] = []
  const pageTextPath = path.join(evidenceDir, 'page.txt')
  try {
    await writeFile(pageTextPath, `${pageText}\n`)
    evidence.push(path.relative(outDir, pageTextPath))
  } catch {
    // Evidence capture is best-effort.
  }

  const screenshotName = failure ? 'failure.png' : 'final.png'
  const screenshotPath = path.join(evidenceDir, screenshotName)
  try {
    await page.screenshot({ path: screenshotPath, fullPage: true })
    evidence.push(path.relative(outDir, screenshotPath))
  } catch {
    // Evidence capture is best-effort.
  }

  const tracePath = path.join(evidenceDir, 'trace.zip')
  try {
    await context.tracing.stop({ path: tracePath })
    evidence.push(path.relative(outDir, tracePath))
  } catch {
    // Evidence capture is best-effort.
  }

  const logPath = path.join(evidenceDir, 'console.log')
  const logLines = [
    ...consoleErrors.map((line) => `[console.error] ${line}`),
    ...pageErrors.map((line) => `[pageerror] ${line}`),
    ...failedRequests.map((line) => `[requestfailed] ${line}`),
    ...httpErrors.map((line) => `[http] ${line}`),
  ]
  try {
    await writeFile(logPath, `${logLines.join('\n')}\n`)
    evidence.push(path.relative(outDir, logPath))
  } catch {
    // Evidence capture is best-effort.
  }

  await context.close().catch(() => undefined)

  return {
    id: test.id,
    journey: test.journey,
    priority: test.priority,
    contract: test.contract,
    status: failure ? 'fail' : 'pass',
    durationMs: Date.now() - started,
    error: failure?.message,
    pageText,
    failureType: failure
      ? classifyFailure(failure, failedStep, pageErrors, failedRequests, httpErrors)
      : undefined,
    evidence,
    consoleErrors,
    pageErrors,
    failedRequests,
    httpErrors,
  }
}

export async function runPlan(planPath: string, outDir: string): Promise<RunResult> {
  const plan = await loadPlan(planPath)
  const started = Date.now()
  const startedAt = new Date(started).toISOString()

  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'plan.json'), JSON.stringify(plan, null, 2))

  const browser: Browser = await chromium.launch({ channel: 'chrome', headless: true }).catch((error: unknown) => {
    throw new Error(`无法启动本机 Chrome（请确认已安装 Google Chrome）：${error instanceof Error ? error.message : String(error)}`)
  })
  const results: TestResult[] = []

  try {
    for (const test of plan.tests) {
      results.push(await runTest(browser, plan.release.baseUrl, outDir, test))
    }
  } finally {
    await browser.close().catch(() => undefined)
  }

  const run: RunResult = {
    planFile: planPath,
    startedAt,
    durationMs: Date.now() - started,
    baseUrl: plan.release.baseUrl,
    tests: results,
  }

  await writeFile(path.join(outDir, 'results.json'), JSON.stringify(run, null, 2))
  return run
}
