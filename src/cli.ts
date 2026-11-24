#!/usr/bin/env bun
import { Command } from 'commander'
import pkg from '../package.json'
import { generateReport } from './report'
import { defaultRunDir, runRelease } from './run-release'

const program = new Command()

program
  .name('qagent')
  .description('QAgent — a release QA owner')
  .version(pkg.version)

program
  .command('run')
  .description('run a structured test plan and generate the quality report')
  .requiredOption('--plan <path>', 'path to a test plan JSON')
  .option('--out <dir>', 'output directory (default: .qagent/runs/<timestamp>)')
  .action(async (options: { plan: string; out?: string }) => {
    const out = options.out ?? defaultRunDir()
    const { run, paths } = await runRelease(options.plan, out)
    const failed = run.tests.filter((test) => test.status === 'fail').length
    console.log(`qagent: ${run.tests.length} tests, ${failed} failed`)
    console.log(`report: ${paths.markdown}`)
    console.log(`html:   ${paths.html}`)
    if (failed > 0) process.exitCode = 1
  })

program
  .command('report')
  .description('regenerate the quality report from an existing run')
  .requiredOption('--run <dir>', 'run directory')
  .action(async (options: { run: string }) => {
    const paths = await generateReport(options.run)
    console.log(`report: ${paths.markdown}`)
    console.log(`html:   ${paths.html}`)
  })

async function main(): Promise<void> {
  if (process.argv.length === 2) {
    if (!process.stdout.isTTY) {
      program.outputHelp()
      return
    }
    const { runTui } = await import('./tui/app')
    await runTui(process.cwd())
    return
  }

  await program.parseAsync(process.argv)
}

main().catch((error: unknown) => {
  if (process.env.QAGENT_DEBUG) {
    console.error(error)
  } else {
    console.error(`qagent: ${error instanceof Error ? error.message : String(error)}`)
  }
  process.exit(1)
})
