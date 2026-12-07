# insight-22 — Fraîcheur du registre curaté (`verifiedAt`) : anti-drift docs providers (2026-12-07)

## §1 — Symptôme (vague QA 4)

Plusieurs modèles affichent « capacités non vérifiées » ou des capabilities manquantes (Mistral,
Grok image/vidéo/X-search, Voxtral absent) alors que les docs officielles sont détaillées. Le
registre curaté (`modelRegistry.curated.ts`) est la source de vérité des capabilities, mais rien
n'oblige à le re-vérifier quand une doc provider évolue.

## §2 — Leçon / règle proposée (approuvée par le responsable 2026-12-07)

Ajouter un **test CI** : toute entrée `provenance:'curated'` doit avoir `verifiedAt` renseigné +
une référence de doc provider (champ ou commentaire), et un warning si `verifiedAt` > 90 jours
(à durcir en erreur après une période de grâce). Objectif : qu'une doc qui évolue déclenche une
re-vérification tracée au lieu d'un drift silencieux.

## §3 — Où le développer

US-J9-24 (passe robustesse capabilities) : `backend/src/domain/llm/__tests__/modelRegistry.curated.test.ts`
+ éventuellement un gate `scripts/ci/guard-model-registry-freshness.mjs`.
