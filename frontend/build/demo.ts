import { resolve } from 'node:path'
import { build, type Plugin } from 'vite'

const fileName = 'monitor-store.js'

// 別の依存グラフで管理画面をビルドし、通常版の認証クライアントを混ぜない。
async function compileDemo() {
  const client = resolve('src/lib/supabase.ts')
  const result = await build({
    configFile: false,
    publicDir: false,
    envFile: false,
    envPrefix: 'ITOGUCHI_DEMO_',
    define: {
      'import.meta.env.VITE_STRIPE_PRO_PRICE_ID': JSON.stringify('demo'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://demo.invalid'),
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    esbuild: { jsx: 'automatic', jsxDev: false },
    logLevel: 'error',
    plugins: [{
      name: 'demo-data',
      enforce: 'pre',
      async resolveId(source, importer) {
        if (!importer || !source.match(/\/supabase(\.ts)?$/)) return
        const found = await this.resolve(source, importer, { skipSelf: true })
        if (found?.id === client) return resolve('src/demo/client.ts')
      },
      load(id) {
        if (id === client) throw new Error('Unexpected production client in demo')
      },
    }],
    build: {
      write: false,
      lib: { entry: resolve('src/demo/main.tsx'), name: 'StoreDemo', formats: ['iife'] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!('output' in output)) throw new Error('Missing demo output')
  const chunk = output.output.find(item => item.type === 'chunk' && item.isEntry)
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing demo entry')
  return chunk.code
}

export function demoPlugin(): Plugin {
  let pending: Promise<string> | undefined
  return {
    name: 'monitor-store-demo',
    configureServer(server) {
      server.watcher.on('change', file => {
        if (file.startsWith(resolve('src'))) pending = undefined
      })
      server.middlewares.use('/' + fileName, async (_req, res, next) => {
        try {
          const code = await (pending ??= compileDemo())
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(code)
        } catch (e) {
          pending = undefined
          next(e)
        }
      })
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: await compileDemo() })
    },
  }
}
