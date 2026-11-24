import path from 'node:path'
import { generateReport, type ReportPaths } from './report'
import { runPlan } from './runner'
import type { RunResult } from './types'

export function defaultRunDir(root = process.cwd()): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return path.join(root, '.qagent', 'runs', stamp)
}

export async function runRelease(
  planPath: string,
  outDir = defaultRunDir(),
): Promise<{ run: RunResult; paths: ReportPaths; outDir: string }> {
  const run = await runPlan(planPath, outDir)
  const paths = await generateReport(outDir)
  return { run, paths, outDir }
}
