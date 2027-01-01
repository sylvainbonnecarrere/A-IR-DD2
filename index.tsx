// L3 (chantier sécurité point 5) : Monaco ESM bundlé AVANT tout montage d'editeur
// (loader.config + workers) — importé en premier pour s'exécuter avant le graphe App.
import './services/monacoSetup';
import { purgeLegacyGuestLlmConfigs } from './utils/SettingsStorage';

// Lot R1 (alerte sécurité #214) : purge legacy des configs LLM guest au démarrage,
// y compris non authentifié — aucune clé API ne doit persister en localStorage.
purgeLegacyGuestLlmConfigs();
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { LocalizationProvider } from './contexts/LocalizationContext';

// QA 2026-12-04 : StrictMode retiré — @reactflow/core@11.11.4 `useNodeOrEdgeTypes` émet
// l'erreur 002 quand shallow(prevKeys, keys) === true, et le double rendu StrictMode de React 19
// déclenche ce cas au montage même avec NODE_TYPES/EDGE_TYPES gelés au module (faux positif
// systématique, voir erreurs/2026-12-04-qa-csp-inline-stale-server.md). Le prop onError de
// <ReactFlow> ne peut pas l'attraper (posé après le montage via useEffect). Aucun impact en
// prod (le check est dev-only). Le filtre onError '002' reste en place dans WorkflowCanvas.
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <LocalizationProvider>
    <App />
  </LocalizationProvider>,
);
