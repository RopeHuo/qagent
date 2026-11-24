#!/usr/bin/env node
import { Command } from 'commander'
import { generateReport } from './report'
import { runPlan } from './runner'

const program = new Command()

program
  .name('qagent')
  .description('QAgent — a release QA owner')
  .version('0.0.1')

program
  .command('run')
  .description('run a structured test plan')
  .requiredOption('--plan <path>', 'path to a test plan JSON')
  .option('--out <dir>', 'output directory', 'spike/runs/latest')
  .action(async (options: { plan: string; out: string }) => {
    const result = await runPlan(options.plan, options.out)
    const failed = result.tests.filter((test) => test.status === 'fail').length
    console.log(`qagent: ${result.tests.length} tests, ${failed} failed`)
    console.log(`results: ${options.out}/results.json`)
    if (failed > 0) process.exitCode = 1
  })

program
  .command('report')
  .description('generate a quality report from a run')
  .requiredOption('--run <dir>', 'run directory')
  .action(async (options: { run: string }) => {
    const reportPath = await generateReport(options.run)
    console.log(`report: ${reportPath}`)
  })

async function main(): Promise<void> {
  // 无参数 = 打开 TUI。TUI 依赖 Bun 的原生 FFI，Node 下退化为提示。
  if (process.argv.length === 2) {
    if (typeof (process.versions as { bun?: string }).bun === 'string') {
      const { runTui } = await import('./tui/app')
      await runTui(process.cwd())
      return
    }
    console.log('QAgent TUI 需要 Bun 运行时；子命令用法见 qagent --help')
    process.exitCode = 1
    return
  }

  await program.parseAsync(process.argv)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})