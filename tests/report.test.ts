import { describe, expect, test } from 'bun:test'
import { buildReport } from '../src/report'
import type { Plan, RunResult, TestResult } from '../src/types'

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    version: '0.1',
    release: { name: 'release', baseUrl: 'http://example.test', journeys: ['a'] },
    qualityGraph: {
      journeys: [{ id: 'a', name: 'A', criticality: 'P0' }],
      risks: [],
    },
    tests: [{ id: 'T-1', journey: 'a', priority: 'P0', contract: 'A works', steps: [] }],
    ...overrides,
  }
}

function result(overrides: Partial<TestResult> = {}): TestResult {
  return {
    id: 'T-1',
    journey: 'a',
    priority: 'P0',
    contract: 'A works',
    status: 'pass',
    durationMs: 1,
    evidence: [],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    ...overrides,
  }
}

function run(tests: TestResult[]): RunResult {
  return {
    planFile: 'plan.json',
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
    baseUrl: 'http://example.test',
    tests,
  }
}

describe('buildReport', () => {
  test('no results is never SHIP', () => {
    const report = buildReport(plan({ tests: [] }), run([]))
    expect(report.recommendation).toBe('needs_human')
    expect(report.confidence).toBe('low')
    expect(report.coverage.journeys).toBe(0)
    expect(report.coverage.journeysTotal).toBe(1)
  })

  test('missing critical journeys is never SHIP', () => {
    const report = buildReport(
      plan({
        release: { name: 'release', baseUrl: 'http://example.test', journeys: ['a', 'b', 'c'] },
        qualityGraph: {
          journeys: [
            { id: 'a', name: 'A', criticality: 'P0' },
            { id: 'b', name: 'B', criticality: 'P0' },
            { id: 'c', name: 'C', criticality: 'P1' },
          ],
          risks: [],
        },
      }),
      run([result()]),
    )
    expect(report.recommendation).toBe('needs_human')
    expect(report.coverage.journeys).toBe(1)
    expect(report.coverage.journeysTotal).toBe(3)
  })

  test('environment failure on P0 needs a human, not BLOCK', () => {
    const report = buildReport(
      plan(),
      run([result({ status: 'fail', failureType: 'environment_issue', error: 'ECONNREFUSED' })]),
    )
    expect(report.recommendation).toBe('needs_human')
    expect(report.confidence).toBe('low')
    expect(report.defects[0]?.severity).toBe('low')
    expect(report.defects[0]?.priority).toBe('P0')
  })

  test('product bug on P0 blocks', () => {
    const report = buildReport(
      plan(),
      run([result({ status: 'fail', failureType: 'product_bug', error: 'missing title' })]),
    )
    expect(report.recommendation).toBe('block')
    expect(report.defects[0]?.severity).toBe('high')
  })

  test('product bug on P2 ships with risk', () => {
    const report = buildReport(
      plan({
        release: { name: 'release', baseUrl: 'http://example.test', journeys: ['a'] },
        qualityGraph: { journeys: [{ id: 'a', name: 'A', criticality: 'P2' }], risks: [] },
        tests: [{ id: 'T-1', journey: 'a', priority: 'P2', contract: 'A works', steps: [] }],
      }),
      run([result({ priority: 'P2', status: 'fail', failureType: 'product_bug' })]),
    )
    expect(report.recommendation).toBe('ship_with_risk')
    expect(report.confidence).toBe('medium')
    expect(report.defects[0]?.severity).toBe('medium')
  })

  test('all critical journeys passing is SHIP', () => {
    const report = buildReport(plan(), run([result()]))
    expect(report.recommendation).toBe('ship')
    expect(report.confidence).toBe('high')
  })
})
