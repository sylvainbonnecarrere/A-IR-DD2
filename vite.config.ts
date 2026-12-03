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

// US-SEC-07 (J8-SEC) — CSP Report-Only en header HTTP (jamais en <meta>, interdit).
// Même directives que helmet côté backend (server.ts) ; report-uri relatif (prod
// same-origin) + absolu localhost:3001 (dev cross-origin Vite :4000 -> API :3001).
const CSP_REPORT_ONLY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://aistudiocdn.com; " +
  "style-src 'self' 'unsafe-inline' https://aistudiocdn.com; img-src 'self' data: blob:; " +
  "media-src 'self' data: blob:; font-src 'self' data:; " +
  "connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:* https://aistudiocdn.com; " +
  "worker-src 'self' blob:; child-src blob:; frame-src blob:; object-src 'none'; base-uri 'self'; " +
  'report-uri /api/csp-report http://localhost:3001/api/csp-report';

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
      headers: { 'Content-Security-Policy-Report-Only': CSP_REPORT_ONLY },
    },
    preview: {
      headers: { 'Content-Security-Policy-Report-Only': CSP_REPORT_ONLY },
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
