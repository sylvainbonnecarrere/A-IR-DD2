# US-J10-E04 — Toaster unifié (audit v3 §2.2, §7) — Jalon 1

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §2.2, §7 (`ToastTone`, `AppToast`), §8 (`WF-12`), §9 (`P8` contrainte zero-secret transverse).
**Jalon :** 1 — Socle transverse. **Base code :** main `82289088`. **Branche :** `vibe/ux-review-2026-12-21`.

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §1.2) : notifications non unifiées ; le toast existant (ex. page *Connexions API*) est placé trop haut et doit être ancré **en haut à droite, immédiatement sous le header**.
- **Objectif mesurable** (`WF-12`, partie placement) :
  1. Le composant Toast existant devient le **canal standard de communication contextuelle sur toutes les pages**.
  2. **Ancrage géométrique obligatoire** : `top: calc(var(--header-height) + 12px)`, `right: 16px` — ne jamais masquer le header ni les boutons d'action (`Atelier`, publication, `Historique`).
  3. **Code couleur standardisé** `green` / `orange` / `red` avec la sémantique du tableau v3 §2.2.
  4. **Déduplication sur clé fixe** (`workflow-save` pour la sauvegarde) : pas d'empilement de toasts en auto-save — mise à jour/remplacement du toast précédent.
  5. Toast **rouge persistant jusqu'à fermeture manuelle** pour erreur/blocage, avec **lien direct optionnel vers BOS → Monitoring Live**.
- **Ce que l'US ne fait pas** : ne réécrit pas les libellés métier de chaque page au-delà du repositionnement/code couleur/dédup ; les libellés de sauvegarde détaillés (§4.2 v3) sont branchés au **Jalon 2** (US-J10-E05) ; **zero-secret (P8 transverse)** : les messages de toast sont expurgés — aucun secret, payload brut ou chemin sensible, côté emission comme côté affichage.

## 2. Agent responsable

- **Owner principal** : `@07-designer-ux` (charte toasts).
- **Contributeurs** : `@06-frontend` (composant/store), `@18-canvas-supervision-ui` (Carte des Workflows), `@02-securite` / `@10-securite-audit` (zero-secret), `@08-testeur-e2e` (`WF-12`).
- **Fichiers sous responsabilité** : composant Toast existant (page *Connexions API*), `components/NotificationDisplay.tsx`, store toasts, styles globaux (variable `--header-height`), i18n, tests, E2E.

## 3. Analyse d'impact

- **UI global** : repositionnement de tous les toasts applicatifs ; z-index au-dessus du canvas, sous le header visuellement (jamais de masquage du header).
- **Contrats** : `ToastTone = 'green' | 'orange' | 'red'` ; `AppToast { id, tone, message, link?: { label, to } }` (v3 §7).
- **Dédup** : clé fixe `workflow-save` — un seul toast de sauvegarde à la fois (remplacement), y compris en auto-save (Jalon 2 branchera les transitions d'état de sauvegarde sur ce canal).
- **Sécurité** : zero-secret strict — messages expurgés ; liens sans paramètre sensible ; non-régression semi-E2E anti-leak (US-SEC-09/10).

## 4. Dépendances

- **US-J10-E09** (header Carte, Jalon 1) : structure stable du header pour le calcul de `--header-height` et l'ancrage.
- **Jalon 4 (US-J10-E07)** : la page **BOS → Monitoring Live** n'existe pas encore au Jalon 1 — l'assertion **lien** de `WF-12` est reportée au Jalon 4 (WF-12 rejouée intégralement) ; au Jalon 1, `WF-12` valide le **placement sous header + toast rouge persistant**. **Point d'arbitrage de gate** (§13 du dossier `GATE-JALON-1-VALIDATION.md`).
- Non-régression : semi-E2E anti-leak, toasts existants (Connexions API).

## 5. Contrats et spécification fonctionnelle

- **Ancrage** : `top: calc(var(--header-height) + 12px)`, `right: 16px` (v3 §2.2) — asserté par bounding box en E2E.
- **Sémantique des tones (v3 §2.2)** :
  - **Vert** : succès/état nominal — fermeture automatique courte ; en auto-save, remplacement du toast précédent (dédup).
  - **Orange** : avertissement/opération en cours ou partielle — lien direct **optionnel** vers Monitoring Live (onglet concerné).
  - **Rouge** : erreur/blocage runtime ou sauvegarde — **persistant jusqu'à fermeture manuelle** ; pour un problème runtime, **lien direct vers BOS → Monitoring Live** pré-filtré sur le workflow courant (lien activé au Jalon 4).
- **Dédup** : `AppToast.id` unique ; clés fixes (`workflow-save`) ; pas d'empilement.
- **Invariants** : zero-secret dans `message` et `link` ; aucun toast ne masquer le header ou les boutons d'action.

## 6. Erreurs et politique de dégradation

- Toast rouge = persistant jusqu'à action manuelle ; toast vert = fermeture auto courte ; orange = selon opération.
- Échec d'affichage d'un toast : pas de 500, log front sans payload.
- Messages d'erreurruntime/sauvegarde : expurgés (zero-secret) ; jamais de stack trace ou clé dans un toast.

## 7. UX et texte utilisateur

- Position : haut droite sous le header ; code couleur lisible (vert/orange/rouge) avec icône associated.
- Exemples de libellés (v3 §2.2/§4.2, branchés progressivement) : « Workflow enregistré », « Modifications enregistrées automatiquement », « Enregistrement automatique… », problème runtime avec lien Monitoring Live.
- Accessibilité : `aria-live` sur le conteneur toasts, testids `app-toast`, `app-toast-<tone>` ; i18n ×6.

## 8. Plan d'implémentation

1. Inventaire des toasts existants (Connexions API en premier).
2. Composant unifié + ancrage géométrique + tones + dédup par `id`.
3. Migration des pages existantes sur le canal unifié.
4. Tests composant (position, tones, dédup) + E2E `WF-12` (placement) ; non-régression anti-leak.
5. Insight §10 + index US-AGENTS.

## 9. Tests obligatoires

- **Composant** : ancrage `boundingBox.y >= headerBox.y + headerBox.height` ; tones green/orange/red ; dédup sur `workflow-save` (un seul toast à la fois) ; rouge persistant.
- **E2E `WF-12`** (v3 §8, partie Jalon 1) : toast rouge à l'ouverture sur problème runtime simulé, position sous header assertée ; **lien Monitoring Live : assertion reportée au Jalon 4** (point de gate).
- **Non-régression** : semi-E2E anti-leak (US-SEC-09/10) — 0 secret dans les toasts ; toasts Connexions API.
- **Condition de passage à l'US suivante** : `WF-12` (placement) vert en CI + anti-leak vert.

## 10. Livrables attendus

- Composant Toast unifié + store (`AppToast`, `ToastTone`) ; ancrage §2.2 ; dédup `workflow-save` ; migration pages existantes ; i18n ×6 ; tests composant ; E2E `WF-12` (placement) ; insight §10 ; index US-AGENTS.

## 11. Définition de fini

- [ ] `WF-12` (placement sous header + toast rouge persistant) vert en CI ; dédup prouvée.
- [ ] 0 secret dans les toasts (tests + grep) ; semi-E2E anti-leak vert.
- [ ] CI verte au head PR ; 0 erreur console ; insight §10 consigné.
- [ ] Point de gate tranché : assertion du **lien** Monitoring Live reportée au Jalon 4 (ou stub exigé par @09).

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks`, sortie E2E `WF-12`, insight §10. (US non implémentée à ce stade — cadrage validé en gate Jalon 1.)

## 13. Risques et rollback

- **Risque** : toast masquant le header/boutons si ancrage incorrect → assertion bounding box E2E.
- **Risque** : lien Monitoring Live pointant vers une page inexistante avant Jalon 4 → report d'assertion (gate) ou stub si @09 l'exige.
- **Rollback** : revert (composant additif, aucune migration).
