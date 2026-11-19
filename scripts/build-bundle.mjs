// 构建 curl 安装用的自包含产物：dist/install/
//
// 目录结构（playwright-core 会在运行时读取 packageRoot 下的
// package.json 与 browsers.json，所以这两个文件必须和 lib/ 同级）：
//
//   dist/install/
//     package.json
//     browsers.json
//     lib/qagent.cjs
//     SHA256SUMS
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'

const root = process.cwd()
const outDir = path.join(root, 'dist', 'install')

await rm(outDir, { recursive: true, force: true })
await mkdir(path.join(outDir, 'lib'), { recursive: true })

await build({
  entryPoints: [path.join(root, 'src', 'cli.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: path.join(outDir, 'lib', 'qagent.cjs'),
  logLevel: 'warning',
})

const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
await writeFile(
  path.join(outDir, 'package.json'),
  `${JSON.stringify({ name: 'qagent', version: pkg.version }, null, 2)}\n`,
)

await cp(
  path.join(root, 'node_modules', 'playwright-core', 'browsers.json'),
  path.join(outDir, 'browsers.json'),
)

const files = ['package.json', 'browsers.json', 'lib/qagent.cjs']
const lines = []
for (const file of files) {
  const hash = createHash('sha256')
    .update(await readFile(path.join(outDir, file)))
    .digest('hex')
  lines.push(`${hash}  ${file}`)
}
await writeFile(path.join(outDir, 'SHA256SUMS'), `${lines.join('\n')}\n`)

console.log(`bundle: ${path.relative(root, outDir)} (qagent ${pkg.version})`)
