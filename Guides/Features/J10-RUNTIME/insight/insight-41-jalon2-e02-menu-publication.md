# Insight-41 — US-J10-E02 : menu de publication — pattern trigger non-toggle + contrat de testids

## Contexte

US-J10-E02 (Jalon 2) remplace le segment « Publication » du header par un menu de
publication 6 états (`J10PublishMenu`). Deux leçons CI durables :

1. **Le trigger d'un dropdown ne doit JAMAIS toggle en fermant.** Le pattern
   `setOpen((v) => !v)` casse les parcours E2E qui enchaînent des actions dans le
   même dropdown (Publier → Activer) : après la première action le dropdown reste
   ouvert (on ne le ferme pas), le clic suivant sur le trigger le **referme** au
   lieu de le rouvrir → l'action suivante est introuvable.
2. **Le contrat de testids entre specs doit être explicite et préservé.** Les specs
   Jalon 1 (`EZIM.Jalon1.socle-transverse`), Gate 1 (`EZIM.Gate1.parcours`) et
   Jalon 2 (`EZIM.Jalon2.cycle-vie`) partagent le même header. Changer un testid
   sans mettre à jour TOUTES les specs casses la non-régression.

## Règles notées (réutilisables)

1. **Trigger de dropdown : `setOpen(true)`, jamais `setOpen((v) => !v)`.** Pattern
   CanvasModeSelector (US-J10-E09) : « un clic répétée sur le trigger ne referme
   pas le menu, ce qui préserve les parcours E2E ». La fermeture se fait par clic
   extérieur ou Échap, pas par re-clic sur le trigger.
2. **Refresh à l'ouverture du dropdown.** `onClick={() => { setOpen(true); void
   refresh(); }}` — force un fetch à chaque ouverture pour éviter la race entre
   l'action précédente (ex. Publier) et l'état affiché dans le dropdown suivant
   (ex. bouton Activer apparaisant seulement après refresh).
3. **Ne JAMAIS fermer le dropdown après une action.** Les handlers d'action
   (`publish`, `activate`, `deactivate`) ne doivent PAS appeler `setOpen(false)`.
   L'utilisateur enchaîne les actions dans le même dropdown (G1-02 : Publier ≠
   Activer, deux étapes distinctes dans le même menu).
4. **Contrat de testids header publication (partagé entre specs)** :
   - Trigger : `workflow-header-publish-menu` (remplace `workflow-publication-menu`
     du Jalon 1 — specs Jalon 1 + Gate 1 mises à jour en conséquence)
   - Actions : `j10-publish-button` (Publier/Réessayer), `j10-activate-button`
     (Activer l'automatisation), `j10-deactivate-button` (Désactiver)
   - Diode : `j10-publish-state-<state>` (workshop/publishing/published/
     published_partial/publish_failed/disabled)
   - Dropdown : `workflow-publish-dropdown`
   Ces testids sont la source de vérité pour les specs E2E — toute modification
   impose de mettre à jour TOUTES les specs qui les référencent.
5. **Publier ≠ Activer (G1-02, non négociable).** Publier crée une release
   (`POST /releases`) sans activer les triggers. Activer active le deployment
   (`POST /deployments/activate`). Les deux actions sont séparées dans le menu,
   jamais combinées. L'action Activer est visible quand le deployment n'est pas
   actif (`status !== 'active' && status !== 'paused_error'`).

## Fichiers (US-J10-E02)

- `components/workflow/J10PublishMenu.tsx` — menu de publication 6 états, trigger
  non-toggle + refresh à l'ouverture, actions Publier/Activer/Désactiver
- `components/workflow/CanvasModeSelector.tsx` — triplet Atelier | menu de
  publication | Historique + diode Atelier avec infobulles §5
- `components/workflow/WorkflowToolbar.tsx` — suppression du dropdown Publication
  Jalon 1
- `hooks/useWorkflowLifecycle.ts` — polling deployment avec gating invité/backend-down
- `types/workflow/lifecycle.contract.ts` — contrat front 6 états (miroir backend)
- Tests : `tests/unit/lifecycle.contract.test.ts` (9 tests),
  `tests/components/WorkflowToolbar.j10-22.test.tsx` (mis à jour)
- Specs E2E : `EZIM.Jalon1.socle-transverse`, `EZIM.Gate1.parcours`,
  `EZIM.Jalon2.cycle-vie` (testids alignés)
