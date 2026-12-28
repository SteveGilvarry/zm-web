import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { TanStackRouterVite } from '@tanstack/router-plugin/vite'
import path from 'path'
import type { Plugin } from 'vite'

/**
 * Moves the inline `<script data-boot>` of index.html into a hashed asset.
 *
 * The script sets the skin and colour scheme before first paint, so it has to
 * be a blocking classic script, which Vite leaves inline. Every deployment
 * sends `script-src 'self'` (docker/nginx.conf.template, zm-api's `[web]`),
 * and that policy refuses inline scripts. A file under /assets keeps the
 * policy strict and gets the long cache lifetime of every other hashed file.
 * The dev server sends no policy, so the script stays inline there.
 */
function externalBootScript(): Plugin {
  const BOOT = /<script data-boot>([\s\S]*?)<\/script>/
  let base = '/'
  return {
    name: 'zm-external-boot-script',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      base = config.base
    },
    generateBundle(_options, bundle) {
      const html = bundle['index.html']
      if (!html || html.type !== 'asset' || typeof html.source !== 'string') {
        this.error('index.html is missing from the bundle')
      }
      const match = BOOT.exec(html.source)
      if (!match) this.error('index.html has no <script data-boot> to move out')
      const ref = this.emitFile({ type: 'asset', name: 'skin-boot.js', source: match[1].trim() + '\n' })
      html.source = html.source.replace(BOOT, `<script src="${base}${this.getFileName(ref)}"></script>`)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Backend zm_api address for the dev proxy. Set VITE_API_PROXY_TARGET in a
  // local (gitignored) .env file — see .env.example.
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8080'
  // Public path the built app is served from. Leave as '/' unless the
  // dashboard lives under a sub-path (e.g. VITE_BASE=/zm/). Must end in '/'.
  const base = env.VITE_BASE || '/'
  const proxy = { target: apiTarget, changeOrigin: true, ws: true }

  return {
  base,
  plugins: [
    TanStackRouterVite({
      quoteStyle: 'single',
      // Colocated test files (e.g. src/routes/settings/state.test.tsx) are not
      // route modules — exclude them from the router scan so dev-mode doesn't
      // warn about a missing Route export on every file save.
      routeFileIgnorePattern: '\\.(test|spec)\\.tsx?$',
    }),
    react(),
    tailwindcss(),
    externalBootScript(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // The licences of the packages in the bundle, which ask to be distributed
    // with it. The fonts' own are next to them in public/fonts.
    license: { fileName: 'licenses.md' },
    rolldownOptions: {
      output: {
        // Split the framework out of the entry chunk. Pages are already lazy
        // (one chunk each, hls.js its own), but everything shared still
        // landed in one 540 kB entry that the login page had to download
        // before it could render a username field. React and the TanStack
        // trio change on their own release cadence, so as separate chunks
        // they stay cached across our deploys instead of being invalidated
        // by every application change.
        // Matched on the resolved path, not the package name: the app
        // imports `react-dom/client`, which the name form does not catch —
        // it left 130 kB of react-dom in the entry chunk. Vite 8 bundles with
        // Rolldown, whose `codeSplitting.groups` replaces `manualChunks`;
        // anything no group matches falls back to automatic splitting.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/, priority: 10 },
            { name: 'i18n', test: /node_modules[\\/](i18next|react-i18next)/, priority: 10 },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': proxy,
    },
  },
  // `vite preview` does not inherit `server.proxy`. The seeded e2e suite
  // serves the built app rather than the dev server — same bytes CI ships,
  // and no per-request transform on a two-core runner — so preview needs the
  // same /api route.
  preview: {
    proxy: {
      '/api': proxy,
    },
  },
  }
})
