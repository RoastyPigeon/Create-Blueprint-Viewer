import { defineConfig } from 'vite';
import { cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig(({ mode }) => {
  const release = mode === 'public';
  return {
    build: {
      outDir: release ? 'dist-public' : 'dist',
      copyPublicDir: !release,
      rolldownOptions: {
        output: {
          codeSplitting: { groups: [{ name: 'vendor', test: /node_modules[\\/](three|fflate)[\\/]/ }] },
        },
      },
    },
    plugins: release
      ? [
          {
            name: 'release-downloads',
            transformIndexHtml() {
              return [{ tag: 'meta', attrs: { name: 'viewer-mode', content: 'hosted' }, injectTo: 'head' }];
            },
            async writeBundle({ dir }) {
              await cp('presets.json', resolve(dir, 'presets.json'));
              if (existsSync('public/downloads'))
                await cp('public/downloads', resolve(dir, 'downloads'), { recursive: true });
            },
          },
        ]
      : [],
  };
});
