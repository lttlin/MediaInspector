import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Copy only the static files that ship with this app, never an entire local directory.
const publicAssets = ['mark.svg', 'samples/Ember-Lake.jpg', 'samples/Ember-Lake.mp4']

export default defineConfig({
  base: './',
  // This app uses no client-side environment variables.
  envDir: false,
  envPrefix: [],
  plugins: [
    react(),
    {
      name: 'published-assets',
      apply: 'build',
      generateBundle() {
        const root = realpathSync(new URL('.', import.meta.url))
        for (const fileName of publicAssets) {
          const file = resolve(root, 'public', fileName)
          if (realpathSync(file) !== file)
            throw new Error('Public assets must be regular project files')
          this.emitFile({ type: 'asset', fileName, source: readFileSync(file) })
        }
      },
    },
  ],
  build: {
    copyPublicDir: false,
    license: { fileName: 'third-party-licenses.md' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'media', test: /node_modules\/(mediabunny|exifr)\// }],
        },
      },
    },
  },
})
