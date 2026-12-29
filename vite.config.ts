import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(projectRoot, 'dist');
          const srcAssets = path.resolve(projectRoot, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
      exclude: ['maplibre-gl'],
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // Keep the largest GPU/map dependencies in bounded, separately
              // cacheable chunks. Rolldown can split these groups near maxSize.
              {
                name: 'maplibre-vendor',
                test: /node_modules[\\/]maplibre-gl[\\/]/,
                maxSize: 450 * 1024,
                priority: 30,
                entriesAware: true,
              },
              {
                name: 'pmtiles-vendor',
                test: /node_modules[\\/]pmtiles[\\/]/,
                priority: 30,
                entriesAware: true,
              },
              {
                name: 'three-vendor',
                test: /node_modules[\\/]three[\\/]/,
                maxSize: 450 * 1024,
                priority: 30,
                entriesAware: true,
              },
              { name: 'world-london-whitehall', test: /chunk_london_whitehall[.]json$/ },
              { name: 'world-london-trafalgar', test: /chunk_london_trafalgar[.]json$/ },
              { name: 'world-edinburgh-oldtown', test: /chunk_edinburgh_oldtown[.]json$/ },
              { name: 'world-manchester-civic', test: /chunk_manchester_civic[.]json$/ },
              { name: 'world-glasgow-george', test: /chunk_glasgow_george[.]json$/ },
              { name: 'world-cotswolds-bourton', test: /chunk_cotswolds_bourton[.]json$/ },
              { name: 'world-inverness-river', test: /chunk_inverness_river[.]json$/ },
              { name: 'world-york-ouse', test: /chunk_york_ouse[.]json$/ },
              { name: 'world-settlements', test: /uk_settlements[.]json$/ },
              { name: 'world-manifest', test: /world_manifest[.]json$/ },
            ],
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(projectRoot, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
