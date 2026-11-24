import { readFile } from 'node:fs/promises'
import type { Journey, Plan, Priority, Risk, Step, Target, TestCase } from './types'

const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3'])

function fail(file: string, message: string): never {
  throw new Error(`${file}: ${message}`)
}

function record(value: unknown, field: string, file: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(file, `${field} 必须是对象`)
  }
  return value as Record<string, unknown>
}

function string(value: unknown, field: string, file: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(file, `${field} 必须是非空字符串`)
  }
  return value
}

function array(value: unknown, field: string, file: string): unknown[] {
  if (!Array.isArray(value)) fail(file, `${field} 必须是数组`)
  return value
}

function priority(value: unknown, field: string, file: string): Priority {
  if (typeof value !== 'string' || !PRIORITIES.has(value)) {
    fail(file, `${field} 必须是 P0/P1/P2/P3`)
  }
  return value as Priority
}

function target(value: unknown, field: string, file: string): Target {
  const item = record(value, field, file)
  const result: Target = {}
  for (const key of ['testId', 'role', 'name', 'text', 'selector'] as const) {
    if (item[key] !== undefined) result[key] = string(item[key], `${field}.${key}`, file)
  }
  if (!result.testId && !result.role && !result.text && !result.selector) {
    fail(file, `${field} 至少要有 testId/role/text/selector 之一`)
  }
  return result
}

function step(value: unknown, field: string, file: string): Step {
  const item = record(value, field, file)
  const action = string(item.action, `${field}.action`, file)
  switch (action) {
    case 'goto':
      return { action, path: string(item.path, `${field}.path`, file) }
    case 'click':
      return { action, target: target(item.target, `${field}.target`, file) }
    case 'fill':
      return {
        action,
        target: target(item.target, `${field}.target`, file),
        value: string(item.value, `${field}.value`, file),
      }
    case 'expectVisible':
    case 'expectHidden':
      return { action, target: target(item.target, `${field}.target`, file) }
    case 'expectText':
      return { action, text: string(item.text, `${field}.text`, file) }
    case 'expectUrl':
      return { action, contains: string(item.contains, `${field}.contains`, file) }
    case 'expectEval':
      return { action, expression: string(item.expression, `${field}.expression`, file) }
    case 'setViewport':
      if (typeof item.width !== 'number' || typeof item.height !== 'number') {
        fail(file, `${field} 需要数字 width/height`)
      }
      return { action, width: item.width, height: item.height }
    case 'reload':
      return { action }
    case 'wait':
      if (typeof item.ms !== 'number' || item.ms < 0) {
        fail(file, `${field}.ms 必须是非负数字`)
      }
      return { action, ms: item.ms }
    default:
      return fail(file, `${field}.action 不支持：${action}`)
  }
}

function journey(value: unknown, field: string, file: string): Journey {
  const item = record(value, field, file)
  const routes = item.routes === undefined
    ? undefined
    : array(item.routes, `${field}.routes`, file).map((route, index) =>
        string(route, `${field}.routes[${index}]`, file),
      )
  return {
    id: string(item.id, `${field}.id`, file),
    name: string(item.name, `${field}.name`, file),
    criticality: priority(item.criticality, `${field}.criticality`, file),
    routes,
  }
}

function risk(value: unknown, field: string, file: string): Risk {
  const item = record(value, field, file)
  if (typeof item.score !== 'number') fail(file, `${field}.score 必须是数字`)
  return {
    area: string(item.area, `${field}.area`, file),
    score: item.score,
    reasons: array(item.reasons, `${field}.reasons`, file).map((reason, index) =>
      string(reason, `${field}.reasons[${index}]`, file),
    ),
  }
}

function testCase(value: unknown, field: string, file: string): TestCase {
  const item = record(value, field, file)
  return {
    id: string(item.id, `${field}.id`, file),
    journey: string(item.journey, `${field}.journey`, file),
    priority: priority(item.priority, `${field}.priority`, file),
    contract: string(item.contract, `${field}.contract`, file),
    steps: array(item.steps, `${field}.steps`, file).map((entry, index) =>
      step(entry, `${field}.steps[${index}]`, file),
    ),
  }
}

export async function loadPlan(file: string): Promise<Plan> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    throw new Error(`无法读取计划 ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const plan = record(raw, 'plan', file)
  const release = record(plan.release, 'release', file)
  const graph = record(plan.qualityGraph, 'qualityGraph', file)

  return {
    version: string(plan.version, 'version', file),
    release: {
      name: string(release.name, 'release.name', file),
      baseUrl: string(release.baseUrl, 'release.baseUrl', file),
      journeys: array(release.journeys, 'release.journeys', file).map((entry, index) =>
        string(entry, `release.journeys[${index}]`, file),
      ),
    },
    qualityGraph: {
      journeys: array(graph.journeys, 'qualityGraph.journeys', file).map((entry, index) =>
        journey(entry, `qualityGraph.journeys[${index}]`, file),
      ),
      risks: array(graph.risks, 'qualityGraph.risks', file).map((entry, index) =>
        risk(entry, `qualityGraph.risks[${index}]`, file),
      ),
    },
    tests: array(plan.tests, 'tests', file).map((entry, index) =>
      testCase(entry, `tests[${index}]`, file),
    ),
  }
}
