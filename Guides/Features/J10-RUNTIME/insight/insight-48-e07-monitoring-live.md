# Insight-48 — US-J10-E07 : Monitoring Live (onglet 1, WF-11/WF-12, P7/P8b)

**Contexte :** Jalon 4, commits `f647fdd9` (backend P8b) + `23585a33` (frontend
page Monitoring Live). Gate Jalon 4 validée par @09 (arbitrages M/N/O actés).

## Règles notées (réutilisables)

### Routing — ordre des préfixes

1. **Un préfixe peut matcher une autre route** : `/bos/monitoring-live` matche
   aussi `/bos/monitoring` (startsWith). La route la PLUS SPÉCIFIQUE doit être
   déclarée EN PREMIER dans `ROBOT_PAGE_ROUTE_DEFINITIONS` — `find()` retourne
   le premier match. Toujours vérifier l'ordre des préfixes quand on ajoute une
   route imbriquée.

###Auteur lisible (P8b)

2. **Ne jamais exposer les 8 derniers caractères bruts d'un id utilisateur** :
   résoudre `authorDisplayName` côté backend (jointure User → `username`, repli
   identifiant court stable). La sérialisation whitelistée expose
   `authorDisplayName` ; le front affiche ce champ en priorité.
3. **Attention au `.map(fn)` avec paramètres additionnels** : si `fn` prend un
   2e paramètre optionnel, `.map(fn)` passe l'index comme 2e argument — toujours
   utiliser `.map((entry) => fn(entry))`.

### Confinement du kill switch (P7 / arbitrage O)

4. **L'Arrêt d'urgence (kill switch) est CONFINÉ à une page dédiée**
   (Monitoring Live) — retirer les boutons d'action des cartes Gestion, mais
   un **badge informatif** (lecture seule, ex. « Arrêt d'urgence actif ») peut
   rester pour informer. Ne pas confondre badge info et action.
5. **`Désactiver` (arrêt normal) ≠ Arrêt d'urgence** : deux actions distinctes,
   `Désactiver` reste sur menu de publication + cartes Gestion.

### Toasts avec liens (WF-12)

6. **Le toast rouge runtime-blocked doit exposer un `link` complet** vers la
   page cible (`/bos/monitoring-live?tab=overview`) — le contrat
   `Notification.link = { label, to }` existe déjà dans NotificationContext.

### Indicateurs agrégés (arbitrage M)

7. **Réutiliser les runs/events existants** pour les agrégats (pas de nouvelle
   source) : `listWorkflowRuns` expose status/createdAt — suffisant pour
   nombre par statut + taux de succès sur une fenêtre. Tokens/coût/latence
   nécessitent la trace détaillée (onglet 2, E13).

## Fichiers (US)

- `backend/src/routes/j10WorkflowDeployments.routes.ts` — `serializeAuditEntry`
  expose `authorDisplayName` (jointure User), route audit résout les auteurs.
- `components/bos/BosMonitoringLivePage.tsx` — page Monitoring Live 2 onglets,
  onglet 1 complet (bandeau état/vN, santé runtime, agrégats, audit auteur
  lisible, Arrêt d'urgence confiné).
- `utils/robotPageRouting.ts` + `components/RobotPageRouter.tsx` — route
  `/bos/monitoring-live` (matchée avant bosSupervision).
- `data/robotNavigation.ts` — menu latéral renommé vers `/bos/monitoring-live`.
- `components/workflow/RuntimeBlockedToast.tsx` — WF-12 : link toast rouge.
- `components/workflow/WorkflowPilotageControls.tsx` — retrait boutons kill
  des cartes Gestion (arbitrage O).
- `Guides/Features/J10-RUNTIME/PROPOSITION-CONTRAT-P8-zero-secret-json-io.md` —
  proposition contrat P8 pour @02 (arbitrage N).
