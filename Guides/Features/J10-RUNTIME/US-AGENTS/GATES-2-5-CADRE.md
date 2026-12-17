# GATES-2-5-CADRE — Cadre contraint des gates futurs (pas d'US exécutables tant que Gate 1 non validé)

Règle (backlog EZIM §2.5) : **aucun lot N+1 n'est détaillé en US tant que le gate N n'est pas prouvé.**
Ce fichier ne publie que objectifs contraints, critères d'entrée/sortie, responsables prévus et risques.
Source : `../backlog/j10-backlog-consolidation.md` §GATE 2…5 + `../audit-livraison/AUDIT-E-...md` §8.

## GATE 2 — Supervision fidèle (détail interdit tant que G1 non validé)

- **Responsables prévus** : 18 + 15 + 16 + 07 + 08.
- **Objectifs contraints** : rendre réellement la release exacte du run sélectionné ; afficher entrées, sorties, artefacts
  (`ArtifactRef`, G1-06), coût/tokens, durée et erreur par nœud ; distinguer release active et release historique ;
  rejouer à l'identique depuis la Supervision ; rendre `waiting_human` utilisable selon `stepId` ; transformer la page
  Gestion en poste de pilotage sans confondre sélection et activation ; pinned/injected/breakpoint nœud (déférés ici).
- **Entrée** : Gate 1 VALIDÉ. **Sortie** : identifier en **moins d'une minute** le workflow, la release, le trigger,
  le nœud et l'erreur d'un run historique (preuve filmée + E2E).
- **Risques** : 2e source de vérité (interdit) ; logique runtime dans `V2AgentNode` (interdit) ; payloads complets dans les logs (interdit).

## GATE 3 — Exploitabilité représentative (détail interdit tant que G2 non validé)

- **Responsables prévus** : 16 + 17 + 04 + 02/10 + 08.
- **Objectifs contraints** : worker dédié ; egress staging installé et contrôlé (`gateway-egress-setup.sh` **puis** `--check`,
  deux commandes séparées) ; **isolation egress stricte par run** (insight-16) ; credential Vault réel ; crash/restart worker ;
  concurrence bornée et recovery ; métriques/alertes consommables ; rétention et sauvegarde ; freshness snapshot < 15 min ;
  MongoDB supporté ; test de charge reproductible ; **cookie HttpOnly, CSP enforce, refus `apiKey` legacy avant exposition publique**.
- **Entrée** : Gates 1–2 validés. **Sortie** : un run CRON réel sur staging survit au redémarrage du worker, respecte
  l'egress et reste observable (logs + captures + rapport opérateur).
- **Risques** : secrets en clair ; fenêtres de maintenance egress ; rollback `--remove` à tester avant.

## GATE 4 — Capacités extensibles (détail interdit tant que G3 non validé)

- **Responsables prévus** : 09 + 15 + 16 + 01 + 02.
- **Objectifs contraints** : registre de capacités (définition/version/instance/permission/credential/point d'exécution),
  ports typés, relations data/control/trigger/capability explicites, adaptateurs tool/function/MCP/connector/trigger/media
  processor. Une nouvelle capacité s'ajoute **sans branche spécifique dans le coordinateur**.
- **Entrée** : Gates 1–3 validés. **Sortie** : démo + tests d'un nouveau type de capacité enregistré/validé/exécuté/supervisé.
- **Risques** : ne pas confondre capacité exécutable et instructions (skills) ; contrat Connection/Credential avant Nango ;
  sandbox du serveur MCP avant adoption ; cycles interdits (DAG — boucle = sémantique explicite + ADR).

## GATE 5 — J11-MEDIA redimensionné (détail interdit tant que Gates 1–3 non validés)

- **Travaux autorisés en parallèle** (s'ils ne modifient pas le parcours) : contrats d'artefacts (G1-06), hashes, TTL,
  références immuables, publication minimale dans le catalogue, stockage isolé.
- **Différés** : boutons médias sur les nœuds ; montage/preview riche ; transformations binaires lourdes ; stockage cloud avancé.
- **Entrée** : Gates 1–3 validés. **Sortie** : un artefact binaire de run est référencé par `ArtifactRef`, stocké avec TTL,
  prévisualisé et rejoué (E2E + rapport).
- **Risques** : quotas/taille de stockage ; intégrité (hash à la lecture) ; path escape ; zero-secret (pas d'URL signée longue durée côté navigateur).

## Hors route critique (rappel)

Migration React Flow 11→12 (lot dédié après Gate 1) · Firecracker (tant que le gateway Docker répond aux contraintes) ·
Mongoose 9 + majors Jest/ESLint (jalon infra séparé) · Nango/OAuth/MCP global (après Gate 4).
