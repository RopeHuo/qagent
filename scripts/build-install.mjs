import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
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

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
execFileSync(
  process.execPath,
  ['build', '--compile', path.join(root, 'src', 'cli.ts'), '--outfile', path.join(outDir, asset)],
  { stdio: 'inherit' },
)

const hash = createHash('sha256')
  .update(await readFile(path.join(outDir, asset)))
  .digest('hex')
await writeFile(path.join(outDir, 'SHA256SUMS'), `${hash}  ${asset}\n`)

console.log(`install bundle: ${path.relative(root, outDir)} (${asset})`)
