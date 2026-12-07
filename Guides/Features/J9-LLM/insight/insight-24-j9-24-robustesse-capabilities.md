# insight-24 — Passe robustesse capabilities (US-J9-24, 2026-12-07)

Développe insight-20 §1 (drift miroir mapping back/front → gate de parité, ACCEPTÉ) et
insight-22 (fraîcheur `verifiedAt` du registre curaté → test CI).

## §1 — Ce qui a été livré

1. **Gate CI `scripts/ci/guard-capability-mapping-parity.mjs`** (job `security.yml`
   `capability-mapping-parity` + self-test, scripts `audit:gate:capability-mapping-parity{,:self-test}`)
   : la table back du backfill 009 (`DESCRIPTOR_CAPABILITY_TO_CAPABILITY_STRINGS`) et la table
   front (`DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES`) doivent couvrir exactement les mêmes champs
   de `ModelCapabilities` (contrat `modelDescriptor.ts`) avec les mêmes valeurs ordonnées, plus le
   profil conservateur des deux côtés (`Chat` en tête, repli `provenance:'inferred'` → `['Chat']`).
2. **Test fraîcheur registre** (`modelRegistry.curated.test.ts`) : toute entrée
   `provenance:'curated'` a `verifiedAt` renseigné, ISO valide (round-trip), et récent
   (< 90 j ; `console.warn` au-delà — à durcir en erreur après la période de grâce).
3. **Matrice E2E échantillon** (décision Q3 : Mistral, Grok, Gemini, Anthropic, Bedrock + Ollama
   local × chat/vision/toolCalling/webSearch/imageGeneration) : 28 tests front par combinaison
   (formulaire prototype, instance, boutons canvas, panel si local, exécution bouchonnée BFF-only)
   + contre-vérification back de l'échantillon contre le registre curaté réel.

## §2 — Pièges / leçons

1. **Le gate compare les VALEURS résolues, pas seulement les clés** : la table front référence
   l'enum `LLMCapability.X`, le back des chaînes littérales — le gate résout l'enum depuis
   `types.ts` pour comparer `['Function Calling']` des deux côtés, ordre inclus (l'état persisté
   doit être identique à ce que le resolver front dérive).
2. **L'échantillon E2E doit rester synchronisé avec le registre réel** : d'où le test back
   `capabilitiesMatrixE2E.j9-24.test.ts` qui fait échouer la PR si le registre évolue sans mettre
   à jour l'échantillon (même règle que le gate de parité).
3. **Exécution bouchonnée en jsdom** : `Response` n'est pas défini dans l'env jsdom de jest —
   mocker `fetchImpl` avec un objet minimal `{ ok, status, json() }` suffit à `completeChat`.
4. **Warn ≠ erreur pour la fraîcheur** (insight-22) : > 90 j = `console.warn` traçable en CI
   aujourd'hui ; durcir en erreur après la période de grâce décidée par le responsable.

## §3 — Pour la prochaine US (J10)

- Matrice complète 11 providers : étendre `SAMPLE` (front + back) dans une seule PR.
- Fraîcheur : re-vérifier `verifiedAt` + dates de retrait providers à chaque vague de registre ;
  durcir le warn > 90 j en erreur quand la grâce sera levée.
- Revue visuelle manuelle des panneaux (QA-testable partiel de l'US) : rejouer prototype +
  instance Mistral et Grok.
