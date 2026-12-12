import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'

function digest(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('base64')
}

export default defineConfig({
  plugins: [
    {
      name: 'cube-buddy-offline',
      apply: 'build',
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          // Include lazy assets (especially the scanner worker) as well as the page itself.
          const files = new Map<string, string>()
          for (const file of Object.values(bundle)) {
            files.set(file.fileName, digest(file.type === 'chunk' ? file.code : file.source))
          }
          const { publicDir } = this.environment.config
          for (const name of readdirSync(publicDir)) {
            if (/\.(png|svg|webmanifest|txt)$/.test(name)) {
              files.set(name, digest(readFileSync(join(publicDir, name))))
            }
          }
          const assets = JSON.stringify([...files].sort())
          const worker = readFileSync('src/sw.js', 'utf8')
          this.emitFile({
            type: 'asset',
            fileName: 'sw.js',
            source: `const version = '${digest(assets + worker)}'\nconst assets = ${assets}\n${worker}`,
          })
        },
      },
    },
  ],
})
