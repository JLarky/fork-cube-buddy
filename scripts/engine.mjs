// Builds and tests the Blood engine, keeping downloads and build databases in the user cache.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, rmSync } from 'node:fs'
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const VERSION = '0.0.20'
// Blood 0.0.20 emits getelementptr nuw, which LLVM versions before 20 cannot read.
const MIN_CLANG_VERSION = 20
const checksums = {
  'linux-arm64': '0a743a752bc9577bb88f3b4a73ca159025f5397d893754c868adaec1799b280c',
  'linux-x86_64': '84c56ebaf9043debfb346ecb1e1463bfe58f95ad533884f2b26b890d7d7d91c7',
  'macos-arm64': '37dc883a2d77a5331526331da3afc10ed796ebaae739c5d676e05614f3cd4d92',
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = join(root, 'blood-engine')
const cacheRoot = resolve(
  process.env.CUBE_BUDDY_CACHE ||
    (process.platform === 'darwin'
      ? join(homedir(), 'Library/Caches')
      : process.env.XDG_CACHE_HOME || join(homedir(), '.cache')),
  'cube-buddy',
)
const platform = `${process.platform === 'darwin' ? 'macos' : process.platform}-${process.arch === 'x64' ? 'x86_64' : process.arch}`
const cache = join(cacheRoot, `blood-${VERSION}-${platform}`)
const flags = ['build', 'engine', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', '3']
const exists = async (p) =>
  access(p).then(
    () => true,
    () => false,
  )
const run = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...options })
const version = (cmd) => {
  if (!cmd) return ''
  const result = run(cmd, ['--version'])
  return result.status === 0 ? `${result.stdout}\n${result.stderr}`.trim() : ''
}
const clangMajor = (output) => {
  if (/Apple clang version/.test(output)) return null
  return Number(output.match(/clang version (\d+)/)?.[1]) || null
}
const lldMajor = (output) => Number(output.match(/LLD (\d+)/)?.[1]) || null
const find = (name) => {
  if (name.includes('/')) return version(name) ? name : ''
  for (const dir of (process.env.PATH || '').split(':')) {
    const path = resolve(dir || '.', name)
    if (version(path)) return path
  }
  return ''
}
const rightBlood = (path) => new RegExp(`\\b${VERSION.replaceAll('.', '\\.')}(?:\\b|$)`).test(version(path))
async function blood() {
  if (process.env.BLOOD) return process.env.BLOOD
  const onPath = find('blood')
  if (onPath && rightBlood(onPath)) return onPath
  if (rightBlood(join(cache, 'blood'))) return join(cache, 'blood')
  if (!checksums[platform])
    throw Error(`Blood ${VERSION} is not available for ${platform}; set BLOOD to a compatible executable.`)
  await mkdir(cacheRoot, { recursive: true })
  const temp = await mkdtemp(join(cacheRoot, '.blood-download-'))
  const interrupted = () => {
    rmSync(temp, { recursive: true, force: true })
    process.exit(1)
  }
  process.once('SIGTERM', interrupted)
  process.once('SIGINT', interrupted)
  try {
    const archive = join(temp, 'blood.tar.gz')
    const response = await fetch(
      `https://github.com/anomalyco/blood/releases/download/v${VERSION}/blood-${VERSION}-${platform}.tar.gz`,
    )
    if (!response.ok) throw Error(`Blood download failed: HTTP ${response.status}`)
    await pipeline(Readable.fromWeb(response.body), createWriteStream(archive))
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(archive)) hash.update(chunk)
    if (hash.digest('hex') !== checksums[platform]) throw Error('Blood archive SHA-256 checksum mismatch')
    const unpack = join(temp, 'unpacked')
    await mkdir(unpack)
    const tar = run('tar', ['-xzf', archive, '-C', unpack], { stdio: 'inherit' })
    if (tar.status !== 0) throw Error('Could not unpack Blood archive')
    if (!rightBlood(join(unpack, 'blood'))) throw Error('The downloaded Blood does not run')
    // Another run may have finished first. Move a broken copy out of the way.
    if (!rightBlood(join(cache, 'blood'))) {
      await rename(cache, join(temp, 'broken')).catch(() => {})
      try {
        await rename(unpack, cache)
      } catch (e) {
        if (!rightBlood(join(cache, 'blood'))) throw e
      }
    }
    return join(cache, 'blood')
  } finally {
    process.removeListener('SIGTERM', interrupted)
    process.removeListener('SIGINT', interrupted)
    await rm(temp, { recursive: true, force: true })
  }
}
function tools() {
  const configuredCc = process.env.BLOOD_CC
  const configuredLd = process.env.BLOOD_WASM_LD
  let cc = configuredCc
  let ld = configuredLd

  if (cc && clangMajor(version(cc)) < MIN_CLANG_VERSION) {
    throw Error(
      `BLOOD_CC found Clang ${clangMajor(version(cc)) ?? 'unknown'}; Clang ${MIN_CLANG_VERSION} or newer is required.`,
    )
  }
  if (ld && lldMajor(version(ld)) < MIN_CLANG_VERSION) {
    throw Error(
      `BLOOD_WASM_LD found LLD ${lldMajor(version(ld)) ?? 'unknown'}; LLD ${MIN_CLANG_VERSION} or newer is required.`,
    )
  }

  for (let number = 23; number >= MIN_CLANG_VERSION && (!cc || !ld); number--) {
    const pairs = [
      [`clang-${number}`, `wasm-ld-${number}`],
      [`/usr/lib/llvm-${number}/bin/clang`, `/usr/lib/llvm-${number}/bin/wasm-ld`],
    ]
    for (const [clangName, linkerName] of pairs) {
      const candidateCc = find(clangName)
      const candidateLd = find(linkerName)
      if (
        candidateCc &&
        candidateLd &&
        clangMajor(version(candidateCc)) >= MIN_CLANG_VERSION &&
        lldMajor(version(candidateLd)) >= MIN_CLANG_VERSION
      ) {
        cc ||= candidateCc
        ld ||= candidateLd
        break
      }
    }
  }

  cc ||= find('/opt/homebrew/opt/llvm/bin/clang')
  ld ||= find('/opt/homebrew/opt/lld/bin/wasm-ld') || find('/opt/homebrew/opt/llvm/bin/wasm-ld')
  cc ||= find('clang')
  ld ||= find('wasm-ld')

  const clang = clangMajor(version(cc || ''))
  const linker = lldMajor(version(ld || ''))
  if (!cc || !ld || clang < MIN_CLANG_VERSION || linker < MIN_CLANG_VERSION) {
    const found = `found Clang ${clang ?? 'none'} and LLD ${linker ?? 'none'}`
    throw Error(
      `${found}; Clang and wasm-ld ${MIN_CLANG_VERSION} or newer are required. Ubuntu: sudo apt install clang-20 lld-20; macOS: brew install llvm lld.`,
    )
  }
  return { cc, ld }
}
async function sourceHash(executable, cc, ld) {
  const hash = createHash('sha256')
  const { size, mtimeMs } = await stat(executable)
  hash.update(JSON.stringify([executable, size, mtimeMs, version(executable), version(cc), version(ld), cc, ld, flags]))
  async function add(path) {
    const info = await stat(path)
    if (info.isDirectory()) for (const entry of (await readdir(path)).sort()) await add(join(path, entry))
    else {
      hash.update(path.slice(engine.length))
      hash.update(await readFile(path))
    }
  }
  for (const p of ['src', 'store.c', 'package.blood']) await add(join(engine, p))
  return hash.digest('hex')
}
// Keeps one database per checkout and drops those of deleted checkouts.
async function database() {
  const dir = join(cacheRoot, 'databases')
  await mkdir(dir, { recursive: true })
  for (const entry of await readdir(dir)) {
    const path = join(dir, entry)
    try {
      const owner = await readFile(join(path, 'checkout'), 'utf8')
      if (owner && !(await exists(owner))) await rm(path, { recursive: true, force: true })
    } catch {
      /* A concurrent run may still be creating it. */
    }
  }
  const owner = await realpath(root)
  const path = join(dir, createHash('sha256').update(owner).digest('hex'))
  await mkdir(path, { recursive: true })
  const marker = join(path, `checkout.${process.pid}`)
  await writeFile(marker, owner)
  await rename(marker, join(path, 'checkout'))
  return join(path, 'db')
}
async function main() {
  const command = process.argv[2],
    keep = process.argv.includes('--keep')
  if (!['build', 'test'].includes(command)) throw Error('Usage: node scripts/engine.mjs build [--keep] | test')
  const start = performance.now()
  const executable = await blood()
  const { cc, ld } = tools()
  const env = { ...process.env, BLOOD_CC: cc, BLOOD_WASM_LD: ld }
  const output = join(root, 'src/engine.wasm'),
    stamp = `${output}.stamp`
  const hash = command === 'build' ? await sourceHash(executable, cc, ld) : ''
  const existing = command === 'build' ? await readFile(output).catch(() => null) : null
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
  if (existing && (await readFile(stamp, 'utf8').catch(() => '')) === `${hash} ${digest(existing)}`) {
    const bytes = existing
    console.log(
      `engine.wasm: ${bytes.length} bytes, gzip ${gzipSync(bytes).length} bytes, ${((performance.now() - start) / 1000).toFixed(2)}s (up to date)`,
    )
    return
  }
  const temp = await mkdtemp(join(tmpdir(), 'cube-buddy-output-'))
  try {
    const db = keep ? await database() : join(temp, 'db')
    const target = join(temp, 'engine.wasm')
    const args = command === 'build' ? [...flags, '-o', target] : ['test', '--release']
    const result = run(executable, ['--db', db, ...args], { cwd: engine, env, maxBuffer: 32 * 1024 * 1024 })
    if (result.error) throw result.error
    if (result.status !== 0) {
      process.stdout.write(result.stdout || '')
      process.stderr.write(result.stderr || '')
      process.exitCode = result.status || 1
      return
    }
    if (command === 'build') {
      const bytes = await readFile(target)
      // Copy through a sibling so the final rename is atomic even across filesystems.
      const sibling = `${output}.${process.pid}.tmp`
      try {
        await writeFile(sibling, bytes)
        await rename(sibling, output)
        if ((await sourceHash(executable, cc, ld)) === hash) await writeFile(stamp, `${hash} ${digest(bytes)}`)
        else await rm(stamp, { force: true })
      } finally {
        await rm(sibling, { force: true })
      }
      console.log(
        `engine.wasm: ${bytes.length} bytes, gzip ${gzipSync(bytes).length} bytes, ${((performance.now() - start) / 1000).toFixed(2)}s`,
      )
    } else console.log(`Blood tests: ${((performance.now() - start) / 1000).toFixed(2)}s`)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
