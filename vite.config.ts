import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function resolveVendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) {
    return undefined;
  }

  if (id.includes('@monaco-editor') || id.includes('monaco-editor')) {
    return 'vendor-monaco';
  }

  if (id.includes('reactflow')) {
    return 'vendor-reactflow';
  }

  if (id.includes('@tanstack/react-query') || id.includes('@google/genai') || id.includes('socket.io-client')) {
    return 'vendor-runtime';
  }

  if (
    id.includes('/react/') ||
    id.includes('/react-dom/') ||
    id.includes('/scheduler/') ||
    id.includes('/use-sync-external-store/') ||
    id.includes('/zustand/')
  ) {
    return 'vendor-react-core';
  }

  return 'vendor';
}

export default defineConfig(() => {
  // Workaround for Windows IPv6 EACCES issues
  // Force Node to use IPv4 only
  if (process.platform === 'win32') {
    process.env.NODE_NO_READLINE = '1';
  }

  return {
    server: {
      port: 4000,
      host: '127.0.0.1',
      strictPort: true,
    },
    plugins: [react()],
    // JAMAIS de secret ici (voir US-SEC-01 / J8-SEC) : un `define` de
    // `process.env.*_KEY` grave la valeur en clair dans le bundle `dist/`.
    // Les clés fournisseurs ne passent plus par le build : saisie via le
    // SettingsModal -> POST /api/llm/credentials (write-only, chiffrée au repos).
    // Garde-fou CI : scripts/ci/anti-secret-bundle.mjs bloque tout `define` de clé.
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      // J8-SEC / US-SEC-10 (insight-04 §3) : jamais de sourcemaps en prod —
      // un `dist/**/*.map` exposerait la structure exacte du code (facilite
      // l'analyse du bundle). Exclus aussi du deploy bundle (deploy.yml) et
      // gate CI `scripts/ci/guard-no-sourcemaps.mjs` (échoue si un .map apparaît).
      sourcemap: false,
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks(id) {
            return resolveVendorChunk(id);
          },
        },
      },
    },
  };
});
