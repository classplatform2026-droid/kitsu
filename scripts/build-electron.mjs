import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(process.cwd(), 'dist-electron');
fs.mkdirSync(outDir, { recursive: true });

await Promise.all([
  build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/main.cjs',
    external: ['electron', './server.cjs'],
    target: 'node22',
  }),
  build({
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/preload.cjs',
    external: ['electron'],
    target: 'node22',
  }),
  build({
    entryPoints: ['server.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/server.cjs',
    external: [
      'electron',
      'vite',
      'express',
      'ws',
      '@google/genai',
      'dotenv',
      'kokoro-js',
      '@huggingface/transformers',
      'onnxruntime-node',
      'sharp',
    ],
    target: 'node22',
  }),
]);

console.log('Built Electron main, preload, and embedded server bundles into dist-electron/');
