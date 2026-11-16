export type Priority = 'P0' | 'P1' | 'P2' | 'P3'
export type TestStatus = 'pass' | 'fail' | 'unverified'
export type FailureType = 'product_bug' | 'test_issue' | 'environment_issue' | 'flaky'
export type Recommendation = 'ship' | 'ship_with_risk' | 'block' | 'needs_human'
export type Confidence = 'high' | 'medium' | 'low'

export interface Target {
  testId?: string
  role?: string
  name?: string
  text?: string
  selector?: string
}

export type Step =
  | { action: 'goto'; path: string }
  | { action: 'click'; target: Target }
  | { action: 'fill'; target: Target; value: string }
  | { action: 'expectVisible'; target: Target }
  | { action: 'expectHidden'; target: Target }
  | { action: 'expectText'; text: string }
  | { action: 'expectUrl'; contains: string }
  | { action: 'expectEval'; expression: string }
  | { action: 'setViewport'; width: number; height: number }
  | { action: 'reload' }
  | { action: 'wait'; ms: number }

export interface Journey {
  id: string
  name: string
  criticality: Priority
  routes?: string[]
}

export interface Risk {
  area: string
  score: number
  reasons: string[]
}

export interface Release {
  name: string
  baseUrl: string
  journeys: string[]
}

export interface TestCase {
  id: string
  journey: string
  priority: Priority
  contract: string
  steps: Step[]
}

export interface Plan {
  version: string
  release: Release
  qualityGraph: {
    journeys: Journey[]
    risks: Risk[]
  }
  tests: TestCase[]
}

export interface TestResult {
  id: string
  journey: string
  priority: Priority
  contract: string
  status: TestStatus
  durationMs: number
  error?: string
  pageText?: string
  failureType?: FailureType
  evidence: string[]
  consoleErrors: string[]
  pageErrors: string[]
  failedRequests: string[]
}

export interface RunResult {
  planFile: string
  startedAt: string
  durationMs: number
  baseUrl: string
  tests: TestResult[]
}
