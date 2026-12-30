# Recommandations — US-SEC-Annexe-A (solution ①, correctif lecture transcript) — 2026-12-30

**Branche :** `vibe/j10-sec-annexe-a-transcript` · **Contrat :** `US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` (annexe A).

## 1. Ce qui a été livré

- `GET /api/j10/runs/:runId` (`j10WorkflowRuns.routes.ts`) : le champ `transcript`
  (aplati depuis `AgentTurnTrace.machineSnapshot.transcript`) passe par
  `buildZeroSecretPreview` (sanitizer partagé Jalon 4) **avant `res.json`** —
  mêmes plafonds, même ordre caviarder → tronquer → sérialiser, **fail-closed**
  `500 ZEROSECRET_PREVIEW_UNAVAILABLE`. Aucun transcript brut n'est sérialisé.
- **Audit rapide** : la seule AUTRE route qui sérialisait un transcript brut était
  `GET /api/j10/runs/:runId/trace` (`j10Runs.routes.ts`) — **aussi corrigée dans
  cette PR** (même correctif). Audit complet : les seuls autres `machineSnapshot`
  du code sont des chemins d'**écriture** (`GenericWorkflowWorker.ts`,
  `workflowRuntimeStore.ts`) — hors périmètre lecture, voir §2.
- **`ZEROSECRET_SOURCE_UNSANITIZED`** : après correctif, **aucun chemin non
  sanitizé ne subsiste** pour le transcript dans les routes → détection non
  nécessaire, documenté ici conformémént au prompt §1.3.
- **Tests bloquants** (`j10-annexe-a-transcript.routes.test.ts`, 8 tests) :
  secrets en valeur sous clé anodine → `[REDACTED]` ; clés sensibles imbriquées ;
  test d'ordre (secret après position de troncature absent + compteurs) ; plafonds
  structurels (512 car./champ, 20 él./tableau, prof 5) ; ownership 404/403
  anti-oracle ; réponse 200 sans secret **inchangée** ; fail-closed simulé → 500
  typé sans payload brut ; même correctif prouvé sur la route trace.
- Non-régression : suites `j10-workflow-runs`, `j10Runs`, `zeroSecretSerializer`,
  `anti-leak` — **62/62 verts** en local.

## 2. Sort proposé pour les solutions ② et ③ (chantier sécurité §4.3/§4.4/§4.9)

- **Solution ② (sanitisation à l'écriture orchestrator)** : à traiter dans le
  chantier sécurité §4.3 — assainir `AgentTurnTrace.machineSnapshot` **avant
  persistance** (deny-by-default) rend la lecture sûre par construction pour les
  NOUVEAUX runs ; les runs historiques restent couverts par le correctif lecture ①
  (déjà en place). **Recommandation : ouvrir ce chantier après merge de cette PR,
  avec revue @02.**
- **Solution ③ (ZeroSecretSerializer global pour toutes les routes j10)** :
  chantier §4.4/§4.9 — centraliser la sanitisation des événements/payloads de run
  dans un service unique. **Recommandation : ne pas l'ouvrir isolément ; la
  regrouper avec ② dans une revue d'architecture sécurité unique (@02 + @03).**
- **Point d'attention détecté pendant les tests** : le fallback de troncature
  globale du sanitizer peut dépasser de quelques octets le plafond 16 Ko quand le
  préfixe tronqué contient beaucoup de quotes JSON (échappement à la
  re-sérialisation) — la convention existante des tests (`totalBytes + 100`,
  marge marqueur) l'absorbe. À signaler à @02 pour une éventuelle amendment du
  contrat (marge documentée) — **pas modifié dans cette PR** (sanitizer réutilisé
  tel quel).

## 3. Séquencement

- La seconde US @09 (**429 read-limiter + bouton S**, prompt
  `us-j10-qa-429-read-limiter-bouton-s.prompt.md`) modifie aussi
  `j10WorkflowRuns.routes.ts` : **elle attend le merge de cette PR** pour éviter
  les conflits (exécution séquentielle demandée).
- Revue **@02-sécurité obligatoire** avant merge (commentaire demandé sur la PR) ;
  revue @09 avant verdict.
