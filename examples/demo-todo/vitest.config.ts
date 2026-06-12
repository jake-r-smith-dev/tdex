import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // the web transform rewrites `new URL(..., import.meta.url)` into a
    // location-based URL that node:fs cannot read; the style tests need the
    // real file URL to load src/style.css from disk
    testTransformMode: {
      ssr: ['**/style.test.ts']
    }
  }
})
