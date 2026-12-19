import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function offlineAssetsPlugin(): Plugin {
  return {
    name: 'aetherwing-offline-assets',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;
      const assets: string[] = ['./'];
      const walk = (dir: string, rel: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name === 'version.json' || entry.name === 'sw.js' || entry.name === 'offline-assets.json' || entry.name === '.nojekyll') {
            continue;
          }
          const full = path.join(dir, entry.name);
          const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            walk(full, nextRel);
          } else {
            assets.push(`./${nextRel}`);
          }
        }
      };
      walk(distDir, '');
      fs.writeFileSync(path.join(distDir, 'offline-assets.json'), JSON.stringify(assets, null, 2) + '\n');
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? './',
  plugins: [react(), tailwindcss(), offlineAssetsPlugin()],
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
