import { build } from 'vite';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
for (const name of ['background', 'content', 'engine', 'worker']) {
  await build({
    configFile: false, root, publicDir: false,
    build: {
      emptyOutDir: false, outDir: 'dist', target: 'chrome120', minify: false,
      lib: { entry: `src/${name}.ts`, name: 'RegexFind', formats: [name === 'content' ? 'iife' : 'es'], fileName: () => `${name}.js` }
    }
  });
}
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await cp(new URL('../public/', import.meta.url), new URL('../dist/', import.meta.url), { recursive: true });
await cp(new URL('../node_modules/zod/LICENSE', import.meta.url), new URL('../dist/ZOD-LICENSE.txt', import.meta.url));
