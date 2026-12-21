#!/usr/bin/env node

/**
 * US-EZIM-G1-05 (Gate 1) — FAUX FOURNISSEUR LLM HTTP de TEST CI, étiqueté
 * « PROTOCOLE ». Usage EXCLUSIF du job CI `j10-e2e-gate1-parcours` :
 *
 *   node backend/scripts/runtime/fake-llm-server.cjs
 *
 * Le hook backend `J10_E2E_FAKE_LLM_BASE_URL` (effectHandlersWiring.ts) route
 * alors le port `llmCaller` du runtime câblé (`wired`) vers CE serveur au lieu
 * du proxy BFF réel. Aucun secret, aucune clé API : le serveur ignore la
 * credential du vault et répond avec une completion deterministic.
 *
 * Ce faux provider ne vaut PAS preuve de provider réelle : la preuve opérateur
 * staging avec vrai provider + Vault réel reste consignée dans
 * `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-1-PARCOURS-E2E.md`.
 *
 * Routes :
 *   POST /complete  → 200 LlmCompleteResponse (finishReason « stop », texte fixed)
 *                     → 500 si `model` contient « fail » (US-EZIM-G2-05 : run en
 *                       échec déterministe pour la preuve Gate 2 — erreur connue)
 *   GET  /health    → 200 { ok: true } (sonde de démarrage CI)
 *   GET  /calls     → 200 { calls: n } (preuve que le run a réellement appelé le faux provider)
 */

const http = require('node:http');

const PORT = Number(process.env.FAKE_LLM_PORT ?? 4099);
const HOST = process.env.FAKE_LLM_HOST ?? '127.0.0.1';
const REPLY_TEXT =
  process.env.FAKE_LLM_TEXT ?? 'Réponse du faux provider LLM « protocole » (US-EZIM-G1-05) — completion deterministic de test CI.';

let calls = 0;

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, provider: 'fake-protocol', label: 'PROTOCOLE — faux LLM de test CI' }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/calls') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ calls, label: 'PROTOCOLE — faux LLM de test CI' }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/complete') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      calls += 1;
      let parsed = {};
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        parsed = {};
      }
      // US-EZIM-G2-05 : model contenant « fail » → 500 avec erreur connue,
      // pour créer un run autonome EN ÉCHEC déterministe (preuve Gate 2).
      const model = parsed.model ?? 'fake-protocol-model';
      if (typeof model === 'string' && model.toLowerCase().includes('fail')) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            error: {
              message: `E2E_GATE2_SIMULATED_ERROR — faux provider LLM en échec simulé (model=${model})`,
              type: 'fake_protocol_error',
            },
          }),
        );
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          provider: parsed.provider ?? 'fake-protocol',
          model,
          finishReason: 'stop',
          text: REPLY_TEXT,
          toolCalls: [],
          usage: { provider: 'fake-protocol', model, tokensIn: 0, tokensOut: 0 },
        }),
      );
    });
    return;
  }

  res.statusCode = 404;
  res.end();
});

server.listen(PORT, HOST, () => {
  console.log(`[fake-llm PROTOCOLE] faux fournisseur LLM de test CI écoute sur http://${HOST}:${PORT} (US-EZIM-G1-05)`);
});
