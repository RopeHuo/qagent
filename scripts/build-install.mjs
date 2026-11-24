import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

if (!process.versions.bun) {
  throw new Error('请用 Bun 运行：bun scripts/build-install.mjs')
}
if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error(`install bundle 必须在 macOS arm64 上构建（当前 ${process.platform}/${process.arch}）`)
}

const root = process.cwd()
const outDir = path.join(root, 'dist', 'install')
const asset = 'qagent-darwin-arm64'
const require = createRequire(import.meta.url)
const playwrightPackageJson = require.resolve('playwright-core/package.json')
const playwrightRoot = path.dirname(playwrightPackageJson)
const packageJSON = await readFile(playwrightPackageJson, 'utf8')
const browsersJSON = await readFile(path.join(playwrightRoot, 'browsers.json'), 'utf8')

// Playwright reads package.json/browsers.json through dynamic paths based on
// __dirname. In a compiled binary that path points at the build machine, so
// replace both reads with the actual data at bundle time.
const embedPlaywrightData = {
  name: 'embed-playwright-data',
  setup(build) {
    build.onLoad(
      { filter: /playwright-core[\\/]lib[\\/](?:package|serverRegistry|coreBundle)\.js$/ },
      async (args) => {
        let contents = await readFile(args.path, 'utf8')
        let changed = false
        contents = contents.replace(
          /((?:const |var )?packageJSON = )require\([^;\n]*?packageRoot, "package\.json"\)\);/g,
          (_, prefix) => {
            changed = true
            return `${prefix}${packageJSON};`
          },
        )
        contents = contents.replace(
          /new Registry\(require\([^;\n]*?packageRoot, "browsers\.json"\)\)\)/g,
          () => {
            changed = true
            return `new Registry(${browsersJSON})`
          },
        )
        if (!changed || /packageRoot, "(?:package|browsers)\.json"/.test(contents)) {
          throw new Error(`无法嵌入 Playwright 数据：${args.path}`)
        }
        return { contents, loader: 'js' }
      },
    )
  },
}

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

const result = await Bun.build({
  entrypoints: [path.join(root, 'src', 'cli.ts')],
  compile: { outfile: path.join(outDir, asset) },
  plugins: [embedPlaywrightData],
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  throw new Error('qagent 编译失败')
}

// Prove the artifact does not read the build machine's node_modules.
const modules = path.join(root, 'node_modules')
const hiddenModules = `${modules}.smoke`
await rename(modules, hiddenModules)
try {
  execFileSync(path.join(outDir, asset), ['--version'], { cwd: tmpdir(), stdio: 'pipe' })
} catch (error) {
  await rm(outDir, { recursive: true, force: true })
  throw new Error(
    `编译产物不是自包含的：${error instanceof Error ? error.message : String(error)}`,
  )
} finally {
  await rename(hiddenModules, modules)
}

const hash = createHash('sha256')
  .update(await readFile(path.join(outDir, asset)))
  .digest('hex')
await writeFile(path.join(outDir, 'SHA256SUMS'), `${hash}  ${asset}\n`)

console.log(`install bundle: ${path.relative(root, outDir)} (${asset})`)
