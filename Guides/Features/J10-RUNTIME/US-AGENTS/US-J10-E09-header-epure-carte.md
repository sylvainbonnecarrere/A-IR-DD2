# US-J10-E09 — Header épuré de la Carte des Workflows (audit v3 §4.1) — Jalon 1

**Référentiel obligatoire :** `../audit-etats-header-snapshots-monitoring-airdd2-v3.md` §1.1, §1.2, §4.1, §8 (`WF-01`).
**Jalon :** 1 — Socle transverse (charte, header & toasts). **Base code :** main `82289088` (PR #164 mergée). **Branche :** `vibe/ux-review-2026-12-21`.

## 1. Décision et objectif

- **Problème réel prouvé** (v3 §1.1/§1.2 ; revue UX 2026-12-21 finding 3.1) : le header de la Carte des Workflows (`components/workflow/WorkflowToolbar.tsx:166-235`) concentre 9 zones — diode WebSocket, nom du workflow, statut du run + verrou, sélecteur de modes, badge runtime J10, commandes J10 (`Tester`/`Annuler`/`Rejouer`), déploiement (`Activer`/`Arrêter`/`Arrêt d'urgence`/swap), `Publier`, export JSON, config. Diagnostics techniques et statuts ambigus polluent le bandeau.
- **Objectif mesurable** (`WF-01`) : à gauche, `Workflow Actuel : <Nom>` **seul** (sans badges `Terminé`, `Runtime bloqué…`, `Préparer le runtime`, `À compléter`) ; à droite/centre, **uniquement** le triplet **`Atelier` | menu de publication | `Historique`** ; `Runtime bloqué`, `Préparer le runtime`, `À compléter`, `Terminé` et `Arrêt d'urgence` **absents du header**.
- **Ce que l'US ne fait pas** : ne change pas la machine de cycle de vie 6 états (US-J10-E01/E02, Jalon 2) ; ne déplace pas physiquement le kill switch vers Monitoring Live (Jalon 4) — il reste accessible via les cartes de *Gérer ses workflows* pendant la transition ; ne touche pas au toaster (US-J10-E04) ; **zero-secret** : aucun badge technique retiré ne réapparaît dans un toast ou un log avec payload non expurgé.

## 2. Agent responsable

- **Owner principal** : `@18-canvas-supervision-ui`.
- **Contributeurs** : `@07-designer-ux` (charte/diodes), `@06-frontend` (client/UI), `@16-runtime-engine-specialist` (badges runtime à migrer), `@09-architecte-applicatif` (arbitrage des relocalisations, §13), `@08-testeur-e2e` (`WF-01`).
- **Fichiers sous responsabilité** : `components/workflow/WorkflowToolbar.tsx`, `components/workflow/CanvasModeSelector.tsx` (structure), `components/workflow/J10RuntimeStatusBadge.tsx` (retrait du header), `components/workflow/J10AtelierRunControls.tsx`, `components/workflow/J10DeploymentControls.tsx`, `components/workflow/J10PublishReleaseControls.tsx`, i18n, tests, E2E.

## 3. Analyse d'impact

- **UI** : refonte de la barre d'outils de la Carte ; le sélecteur de modes conserve sa structure (le remplacement d'`En direct` par le menu de publication 6 états est au Jalon 2, US-J10-E02).
- **Fonctionnel** : `Tester`/`Annuler`/`Rejouer` quittent le header — les essais se font dans les cartes d'agents en mode Atelier (v3 §4.1) ; l'activation/désactivation reste possible via *Gérer ses workflows* (cartes `WorkflowPilotageControls`, G2-04) pendant la transition.
- **Runtime** : `J10RuntimeStatusBadge` quitte le header ; l'information runtime complète atterrit dans **BOS → Monitoring Live** (Jalon 4, US-J10-E07). Entre Jalon 1 et Jalon 4, un problème runtime est signalé par **toast rouge** (US-J10-E04, v3 §2.2).
- **Arbitrage requis (@09)** : sort des icônes **export JSON** et **config** retirées du header par le triplet strict §4.1 (relocalisation proposée : menu de la carte) — point de gate, §13.
- **Sécurité** : zero-secret inchangé ; aucun secret dans les libellés retirés/réaffichés.

## 4. Dépendances

- **US-J10-E03** (bandeau `Workflow Actuel : <Nom>` partagé, Jalon 1) — à livrer dans le même jalon ; E09 consomme le bandeau à gauche.
- **US-J10-E04** (toaster, Jalon 1) pour le signal runtime entre Jalon 1 et Jalon 4.
- Non-régression obligatoire : E2E **Gate 1 Parcours** (`j10-e2e-gate1-parcours`) et **Gate 2 Preuve** (`j10-e2e-gate2-preuve`) ; activation/désactivation via cartes *Gérer ses workflows* (G1-02/G2-04).

## 5. Contrats et spécification fonctionnelle

- **Structure cible (§4.1)** :
  - Gauche : `Workflow Actuel : <Nom>` (testid `workflow-current-name` conservé), **sans** badges techniques.
  - Droite/centre : triplet strict `Atelier` | `menu de publication` | `Historique` (testids `workflow-header-atelier`, `workflow-header-publish-menu`, `workflow-header-history`).
- **Retirés du header** : diode WebSocket, statut du run + verrou, badge runtime J10 + `Préparer le runtime`, commandes J10 (`Tester`/`Annuler`/`Rejouer`), `Activer`/`Arrêter l'automatisation`, `Arrêt d'urgence actif — lever…`, `Publier` isolé, icônes export JSON et config (relocalisation arbitrée).
- **Menu de publication** : structure posée en Jalon 1 avec les actions existantes ; les **6 états** (`Atelier`, `Publication…`, `En ligne`, `Publié (à vérifier)`, `Échec`, `Désactivé`) et diodes sont enrichis au **Jalon 2** (US-J10-E02, v3 §3).
- **État transitoire assumé** : kill switch toujours accessible sur les cartes de *Gérer ses workflows* jusqu'au Jalon 4 (confinement final §6.1).
- **Invariants** : sélection ≠ activation ; run autonome = release figée ; 0 logique runtime dans `V2AgentNode`.

## 6. Erreurs et politique de dégradation

- Le header n'affiche **aucune** erreur technique brute après épurage ; un problème runtime est signalé par toast rouge persistant (US-J10-E04), pas par badge.
- Statut runtime indeterminé après retrait du badge : aucun affichage dans le header (comportement voulu), signal par toast si problème détecté à l'arrivée sur la page.
- Erreurs métier typées uniquement ; aucun succès affiché sur 4xx/5xx ; 0 erreur console navigateur (DoD).

## 7. UX et texte utilisateur

- Triplet libellé : `Atelier` | `Publier` / menu de publication | `Historique` ; infobulles selon état courant (enrichies au Jalon 2).
- Débutant : le header ne montre que le workflow courant et les 3 actions structurantes ; les diagnostics sont dans les toasts et, à terme, Monitoring Live.
- Accessibilité : boutons focusables, `aria-label` sur le menu de publication, testids §5 ; i18n locales existantes (×6).

## 8. Plan d'implémentation

1. Inventaire exhaustif des zones du header (`WorkflowToolbar.tsx`) et de leurs testids.
2. Retrait des badges techniques et commandes (§5) ; conservation du bandeau `Workflow Actuel` (via US-J10-E03).
3. Pose du triplet + menu de publication (structure) ; relocalisation export/config selon arbitrage @09.
4. Tests composant `WorkflowToolbar` ; E2E `WF-01` ; non-régression Gate 1/Gate 2.
5. Insight §10 + mise à jour index US-AGENTS.

## 9. Tests obligatoires

- **Composant** : header épuré — présence du triplet, **absence** de `Runtime bloqué`, `Préparer le runtime`, `À compléter`, `Terminé`, `Arrêt d'urgence` dans le header.
- **E2E `WF-01`** (v3 §8) : header Carte — `Workflow Actuel : <Nom>` à gauche ; seuls `Atelier`, bouton de publication, `Historique` à droite.
- **Non-régression** : `j10-e2e-gate1-parcours`, `j10-e2e-gate2-preuve` ; parcours activation/désactivation via cartes *Gérer ses workflows* ; semi-E2E anti-leak (US-SEC-09/10).
- **Condition de passage à l'US suivante** : `WF-01` vert en CI + non-régression verte (règle des gates EZIM).

## 10. Livrables attendus

- `WorkflowToolbar.tsx` épuré + triplet/menu de publication (structure) ; retrait badges/commandes ; relocalisation export/config (arbitrée) ; i18n ×6 ; tests composant ; E2E `WF-01` ; insight §10 ; index US-AGENTS à jour.

## 11. Définition de fini

- [ ] Header conforme §4.1 : triplet strict, badges techniques absents (`WF-01` vert en CI).
- [ ] Activation/désactivation toujours possibles via *Gérer ses workflows* (non-régression G1-02/G2-04 verte).
- [ ] Relocalisation export/config arbitrée par @09 et implémentée.
- [ ] 0 erreur console navigateur ; semi-E2E anti-leak vert ; CI verte au head PR ; insight §10 consigné.

## 12. Preuve de livraison

- **À consigner à la livraison** : PR + head, `gh pr checks` au head final, sortie E2E `WF-01`, insight §10. (US non implémentée à ce stade — cadrage validé en gate Jalon 1.)

## 13. Risques et rollback

- **Risque** : kill switch temporairement absent du header → mitigé par les cartes *Gérer ses workflows* ; confinement final au Jalon 4 (US-J10-E07, v3 §6.1).
- **Risque** : relocalisation export/config mal reçue → arbitrage @09 en gate avant implémentation.
- **Rollback** : revert du commit header (structure additive, aucune migration).
