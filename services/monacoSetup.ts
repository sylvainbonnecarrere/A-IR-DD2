/**
 * L3 (chantier sécurité point 5, arbitrage @09 2026-12-31) : Monaco en ESM bundlé —
 * JAMAIS le loader AMD CDN jsdelivr (`new Function` / `self.eval`, seul eval du
 * graphe runtime — voir Guides/Features/J10-RUNTIME/erreurs/2026-12-18-qa-ux-atelier-tim-csp.md §0).
 *
 * Importé UNIQUEMENT depuis l'entry `index.tsx` : les imports `?worker` sont
 * spécifiques Vite et ne doivent JAMAIS être chargés par Jest (ts-jest ne résout
 * pas `?worker`) — les tests composants mockent `@monaco-editor/react`.
 *
 * Specifiers compatibles avec la exports map de monaco-editor 0.58
 * (`"./*": "./esm/vs/*.js"`) : `monaco-editor/esm/vs/...` ne résout PAS sous cette
 * map (incident #148) — utiliser `monaco-editor/editor/...` et
 * `monaco-editor/language/...`.
 */
import * as monaco from 'monaco-editor';
import {
  css as monacoCss,
  html as monacoHtml,
  json as monacoJson,
  typescript as monacoTypescript,
} from 'monaco-editor';
import { loader } from '@monaco-editor/react';

import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string): Worker {
    if (label === 'json') return new JsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

// L3 / monaco-editor 0.58 ESM (cause racine de l'échec semi-E2E J7, run 52940633616) :
// le build ESM n'expose PAS `languages.typescript` / `languages.json` etc. — contrairement
// au build AMD `min/vs` qui les greffait via ses contributions. En ESM l'API est exposée
// en EXPORTS NOMMÉS du package (`typescript`, `json`, `css`, `html`). On greffe ces
// namespaces sur `monaco.languages` (objet mutable créé par createMonacoLanguagesAPI,
// PAS un namespace de module) pour conserver le contrat applicatif AMD — ex.
// FunctionEditorTab.tsx:618 utilise `monaco.languages.typescript.typescriptDefaults`.
Object.assign(monaco.languages, {
  typescript: monacoTypescript,
  javascript: monacoTypescript, // javascriptDefaults est exporté par le même module
  json: monacoJson,
  css: monacoCss,
  html: monacoHtml,
});

// Charge Monaco depuis le bundle ESM local — JAMAIS le CDN jsdelivr (CSP bloquante L3).
loader.config({ monaco });
