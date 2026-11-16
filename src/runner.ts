import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core'
import type {
  FailureType,
  Plan,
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
  }
}

function classifyFailure(
  error: Error,
  pageErrors: string[],
  failedRequests: string[],
): FailureType {
  const message = `${error.name}: ${error.message}`
  if (/ECONNREFUSED|ERR_CONNECTION|net::ERR|goto.*Timeout/i.test(message)) {
    return 'environment_issue'
  }
  if (pageErrors.length > 0) return 'product_bug'
  if (failedRequests.length > 0) return 'environment_issue'
  if (/Timeout|waiting for|locator/i.test(message)) return 'product_bug'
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

  let error: Error | undefined
  try {
    for (const step of test.steps) {
      await runStep(page, baseUrl, step)
    }
  } catch (caught) {
    error = caught instanceof Error ? caught : new Error(String(caught))
  }

  let pageText = ''
  try {
    pageText = await page.locator('body').innerText()
  } catch {
    // Page text is best-effort.
  }
  const pageTextPath = path.join(evidenceDir, 'page.txt')
  await writeFile(pageTextPath, `${pageText}\n`)

  const screenshotName = error ? 'failure.png' : 'final.png'
  const screenshotPath = path.join(evidenceDir, screenshotName)
  try {
    await page.screenshot({ path: screenshotPath, fullPage: true })
  } catch {
    // Evidence capture is best-effort.
  }

  const tracePath = path.join(evidenceDir, 'trace.zip')
  try {
    await context.tracing.stop({ path: tracePath })
  } catch {
    // Evidence capture is best-effort.
  }

  const logPath = path.join(evidenceDir, 'console.log')
  const logLines = [
    ...consoleErrors.map((line) => `[console.error] ${line}`),
    ...pageErrors.map((line) => `[pageerror] ${line}`),
    ...failedRequests.map((line) => `[requestfailed] ${line}`),
  ]
  await writeFile(logPath, `${logLines.join('\n')}\n`)

  await context.close()

  const evidence = [
    path.relative(outDir, screenshotPath),
    path.relative(outDir, tracePath),
    path.relative(outDir, logPath),
    path.relative(outDir, pageTextPath),
  ]

  return {
    id: test.id,
    journey: test.journey,
    priority: test.priority,
    contract: test.contract,
    status: error ? 'fail' : 'pass',
    durationMs: Date.now() - started,
    error: error?.message,
    pageText,
    failureType: error ? classifyFailure(error, pageErrors, failedRequests) : undefined,
    evidence,
    consoleErrors,
    pageErrors,
    failedRequests,
  }
}

export async function runPlan(planPath: string, outDir: string): Promise<RunResult> {
  const plan = JSON.parse(await readFile(planPath, 'utf8')) as Plan
  const started = Date.now()
  const startedAt = new Date(started).toISOString()

  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'plan.json'), JSON.stringify(plan, null, 2))

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const results: TestResult[] = []

  try {
    for (const test of plan.tests) {
      results.push(await runTest(browser, plan.release.baseUrl, outDir, test))
    }
  } finally {
    await browser.close()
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
