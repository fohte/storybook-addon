import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import storycap from '@storycap-testrun/browser/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'

declare module 'vitest' {
  interface ProvidedContext {
    fohteStorybookAddonViewport: { width: number; height: number }
  }
}

// @storycap-testrun/browser ships a bundled .d.ts with its own copy of vite's
// `Plugin` type, so it's structurally identical but nominally unrelated to
// ours — cast to sidestep the resulting "unrelated types" error. Typing this
// as `Plugin` (instead of `any`) reintroduces a cascading "exactOptionalPropertyTypes"
// mismatch between vite's own `Plugin` and rollup's, so this stays `any`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see comment above
function asPlugin(plugin: unknown): any {
  return plugin
}

function storyExportId(id: string): string {
  const separatorIndex = id.lastIndexOf('--')
  return separatorIndex === -1 ? id : id.slice(separatorIndex + 2)
}

// @storycap-testrun/browser waits for 500ms of network silence before every
// capture and exposes no option to shorten it, so every story pays that flat
// half second per viewport. Only the floor moves: the window still restarts on
// each resource load, and `document.fonts.ready` plus the metrics-stability
// poll that follow it are untouched.
const NETWORK_IDLE_MS = 100

// The module arrives here either as the shipped `dist/index.mjs` or as an
// esbuild pre-bundle, which reformats the minified source but keeps the literal.
const NETWORK_IDLE_DEFAULT = /=\s*500\s*\)\s*=>\s*new Promise\(/

// A Vite plugin that patches @storycap-testrun/browser's own minified
// source. If a version bump moves the 500ms literal (or removes it), this
// throws at config-load time instead of silently leaving the 500ms wait in
// place — the alternative (staying quiet) would just make every capture
// slower with no visible symptom.
export const storycapNetworkIdle = {
  name: 'storycap-network-idle',
  transform(code: string, id: string) {
    if (
      !id.includes('@storycap-testrun') ||
      !code.includes('PerformanceObserver')
    ) {
      return null
    }

    const patched = code.replace(NETWORK_IDLE_DEFAULT, (match) =>
      match.replace('500', String(NETWORK_IDLE_MS)),
    )
    if (patched === code) {
      // This throw fails config loading itself, before any test runs.
      // eslint-disable-next-line no-restricted-syntax -- Vite plugin transform hook contract: throwing is how a plugin aborts config loading
      throw new Error(
        `storycap-network-idle: no 500ms network-idle default found in ${id}. Drop this plugin if @storycap-testrun made the wait configurable, otherwise re-derive the pattern.`,
      )
    }

    return patched
  },
}

// Blocks all requests except to localhost (Vitest's dev server), so a story
// can't depend on an external CDN request finishing before `afterEach`.
// Doesn't affect Playwright's own CDP connection, which uses a local pipe, not DNS.
export const BLOCK_EXTERNAL_REQUESTS_ARGS = [
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
]

export interface CreateStorybookProjectOptions {
  /** Project name, as shown by `vitest --project <name>`. */
  name: string
  /**
   * Absolute path to the app root that the default `.storybook` config dir
   * and the screenshot output dir are resolved against — typically
   * `path.dirname(fileURLToPath(import.meta.url))` from the consumer's own
   * vitest.config.ts.
   */
  rootDir: string
  viewport: { width: number; height: number }
  /**
   * Screenshots are written to
   * `<rootDir>/__screenshots__/<screenshotsSubdir>/<story file path>/<story ID suffix>.png`,
   * where the suffix is the part after the final `--` and is derived from the
   * CSF export name. It stays stable when the story's display name changes.
   * Existing filenames change to this format when consumers upgrade.
   * Downstream tooling depends on this exact path, so treat it as a stable
   * contract rather than an implementation detail.
   */
  screenshotsSubdir: string
  setupFiles: string[]
  excludeTags?: string[]
  /**
   * `test.maxWorkers`, applied only when `process.env.CI` is set — Vitest
   * reads `maxWorkers` per-project rather than falling back to the root
   * config. Screenshot capture is I/O-bound (network-idle wait, font
   * loading, CDP metric polling), so this can exceed the CI runner's vCPU
   * count, but the right number depends on the runner in use — tune it per
   * consumer rather than trusting this default.
   */
  ciMaxWorkers?: number
}

export function createStorybookProject({
  name,
  rootDir,
  viewport,
  screenshotsSubdir,
  setupFiles,
  excludeTags = [],
  ciMaxWorkers = 8,
}: CreateStorybookProjectOptions) {
  const configDir = path.join(rootDir, '.storybook')
  const screenshotsDir = path.join(
    rootDir,
    '__screenshots__',
    screenshotsSubdir,
  )
  const maxWorkers = process.env['CI'] != null ? ciMaxWorkers : undefined
  const viewportSetupFile = fileURLToPath(
    import.meta.resolve('#vitest-viewport-setup.js'),
  )
  // `import.meta.resolve` maps `#*.js` straight to `./lib/*.js` (this
  // package's own build output) without checking the file exists — running
  // against a fresh clone or a stale `lib/` (before `pnpm run build`, or
  // after editing vitest-viewport-setup.ts without rebuilding) would
  // otherwise leave Vitest to fail on a missing/stale setupFile with no clue
  // this is why.
  if (!existsSync(viewportSetupFile)) {
    // eslint-disable-next-line no-restricted-syntax -- config-load-time invariant check, mirrors storycapNetworkIdle's fail-fast pattern above
    throw new Error(
      `createStorybookProject: ${viewportSetupFile} not found. Run \`pnpm run build\` first.`,
    )
  }

  const plugins = [
    storycapNetworkIdle,
    storybookTest({
      configDir,
      tags: { exclude: excludeTags },
    }),
    asPlugin(
      storycap({
        viewport,
        output: {
          dir: screenshotsDir,
          file: ({ file, id }) => path.join(file, `${storyExportId(id)}.png`),
        },
      }),
    ),
  ]

  return {
    plugins,
    test: {
      name,
      ...(maxWorkers !== undefined && {
        maxWorkers,
        // Vitest requires distinct `sequence.groupOrder` for same-group
        // projects with different `maxWorkers`, and a consumer's sibling
        // project (e.g. a plain "unit" project) won't have `maxWorkers`
        // set — so this project needs its own group whenever it sets one.
        sequence: { groupOrder: 1 },
      }),
      browser: {
        enabled: true,
        api: {
          host: 'localhost',
          allowWrite: true,
          allowExec: true,
        },
        // Pin the browser's timezone so time-dependent stories (calendar
        // "now" indicators, relative timestamps) render identically
        // regardless of the host machine's local timezone.
        //
        // The Playwright page starts at the story `viewport`. Storycap resizes
        // the page while capturing and restores it afterwards.
        provider: playwright({
          contextOptions: { timezoneId: 'Asia/Tokyo', viewport },
          launchOptions: { args: [...BLOCK_EXTERNAL_REQUESTS_ARGS] },
        }),
        headless: true,
        instances: [{ browser: 'chromium' as const }],
      },
      // @storybook/addon-vitest overrides the story viewport to its own
      // 1200x900 default right before mount/play() unless
      // parameters.viewport/globals.viewport are set — vitest-viewport-setup.ts
      // sets them via setProjectAnnotations() so mount/play() see the same
      // `viewport` as the Playwright page and the screenshot above. It must
      // run after the consumer's own setupFiles in case any of them also
      // call setProjectAnnotations().
      setupFiles: [...setupFiles, viewportSetupFile],
      provide: {
        fohteStorybookAddonViewport: viewport,
      },
    },
  }
}
