import path from 'path';
import fs from 'fs';
import { createHash } from 'crypto';
import { defineConfig, type Plugin } from 'vite';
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

// US-SEC-07 (J8-SEC) — CSP Report-Only en header HTTP (jamais en <meta>, interdit par les
// navigateurs). QA 2026-12-03/04 : les scripts inline (importmap + preamble react-refresh
// injecté par @vitejs/plugin-react en dev) provoquaient des violations console à chaque
// chargement. Ils sont autorisés par HASH sha256 (pas de 'unsafe-inline') :
// - hash de l'importmap calculé depuis index.html ;
// - hash du preamble react-refresh (injecté à la volée en dev, stable pour la version épinglée).
// QA 2026-12-04 : le header est posé par MIDDLEWARE à chaque réponse (et non plus figé dans
// server.headers au démarrage) avec un cache indexé sur le mtime de index.html — comme ça le
// hash correspond toujours aux octets réellement servis, même si index.html est édité pendant
// que le serveur tourne (cause de violations persistantes : header calculé au démarrage sur un
// ancien index.html).
const INDEX_HTML_PATH = path.resolve(import.meta.dirname, 'index.html');
// QA 2026-12-04 : en PREVIEW (et prod derrière le backend), c'est dist/index.html qui est servi,
// pas la source — le hash CSP doit donc porter sur dist/index.html, sinon mismatch header/servi
// dès que la source évolue sans rebuild (symptôme QA : header 'sha256-7r3…' vs script servi
// 'sha256-ut6v…'). En DEV c'est la source qui est servie (vérifié : octets identiques).
const DIST_INDEX_HTML_PATH = path.resolve(import.meta.dirname, 'dist/index.html');
const hashCacheByPath = new Map<string, { mtimeMs: number; hashes: string[] }>();
function inlineScriptHashes(htmlPath: string = INDEX_HTML_PATH): string[] {
  const stat = fs.statSync(htmlPath);
  const cached = hashCacheByPath.get(htmlPath);
  if (cached && cached.mtimeMs === stat.mtimeMs) return cached.hashes;
  const html = fs.readFileSync(htmlPath, 'utf8');
  const hashes: string[] = [];
  const re = /<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1].trim().length > 0) hashes.push(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  }
  hashCacheByPath.set(htmlPath, { mtimeMs: stat.mtimeMs, hashes });
  return hashes;
}
function previewIndexHtmlPath(): string {
  return fs.existsSync(DIST_INDEX_HTML_PATH) ? DIST_INDEX_HTML_PATH : INDEX_HTML_PATH;
}
const REACT_REFRESH_PREAMBLE_HASH = "'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='";
// report-uri RELATIF uniquement : en dev/preview, /api est proxé vers le backend (voir
// server.proxy ci-dessous) -> le rapport CSP part en same-origin (plus de 404 vite ni
// ERR_BLOCKED_BY_RESPONSE.NotSameOrigin). En prod same-origin derrière le backend (helmet).
function buildCspReportOnly(htmlPath?: string): string {
  return (
    `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${[...inlineScriptHashes(htmlPath), REACT_REFRESH_PREAMBLE_HASH].join(' ')}; ` +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    "media-src 'self' data: blob:; font-src 'self' data:; " +
    "connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:*; " +
    "worker-src 'self' blob:; child-src blob:; frame-src blob:; object-src 'none'; base-uri 'self'; " +
    'report-uri /api/csp-report'
  );
}
// Middleware posé en dev ET preview : un seul header CSP (les navigateurs intersectent les
// headers CSP multiples — ne JAMAIS en poser deux), recalculé si index.html a changé.
// QA 2026-12-04 : une page HTML servie en 304 (cache navigateur) avec un header CSP frais
// produirait un mismatch hash (page périmée vs header courant) → violation « inline script ».
// On force la revalidation des documents HTML en dev/preview.
const isHtmlRequest = (url: string | undefined): boolean =>
  !url || url === '/' || url.endsWith('.html') || (!url.split('?')[0].includes('.') && !url.startsWith('/api'));
const cspReportOnlyPlugin = (): Plugin => ({
  name: 'csp-report-only-header',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      res.setHeader('Content-Security-Policy-Report-Only', buildCspReportOnly());
      if (isHtmlRequest(req.url)) res.setHeader('Cache-Control', 'no-cache');
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      // preview sert dist/index.html : hash calculé sur CE fichier (pas la source).
      res.setHeader('Content-Security-Policy-Report-Only', buildCspReportOnly(previewIndexHtmlPath()));
      if (isHtmlRequest(req.url)) res.setHeader('Cache-Control', 'no-cache');
      next();
    });
  },
});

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
      // QA 2026-12-04 : le header CSP n'est PLUS dans server.headers (figé au démarrage) mais
      // posé par le middleware du plugin cspReportOnlyPlugin (hash = octets réellement servis).
      // QA 2026-12-03 : proxy /api -> backend en dev pour que le report-uri CSP relatif
      // (/api/csp-report) parte en same-origin (plus de 404 / NotSameOrigin en console).
      proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
    },
    preview: {
      proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
    },
    plugins: [react(), cspReportOnlyPlugin()],
    optimizeDeps: {
      // L3 (chantier sécurité point 5) : Monaco ESM ne doit PAS être pre-bundlé par
      // esbuild — le pre-bundle casse le chargement des workers en dev (incident #148,
      // voir Guides/Features/J10-RUNTIME/erreurs/2026-12-18-semi-e2e-monaco-cdn-flake.md).
      exclude: ['monaco-editor'],
    },
    // JAMAIS de secret ici (voir US-SEC-01 / J8-SEC) : un `define` de
    // `process.env.*_KEY` grave la valeur en clair dans le bundle `dist/`.
    // Les clés fournisseurs ne passent plus par le build : saisie via le
    // SettingsModal -> POST /api/llm/credentials (write-only, chiffrée au repos).
    // Garde-fou CI : scripts/ci/anti-secret-bundle.mjs bloque tout `define` de clé.
    //
    // US-J9-19 (option A, 2026-12-04) : SEULE exception autorisée — allowlist
    // PUBLIQUE de hostnames pour LLM locaux LAN (ex. `ollama.lan,lmstudio.lan`),
    // NON secrète (des noms d'hôtes internes ne divulguent aucun credential ;
    // documentée dans .env.example). Servie depuis VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS.
    define: {
      __LOCAL_ENDPOINT_ALLOWED_HOSTS__: JSON.stringify(process.env.VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS ?? ''),
    },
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
