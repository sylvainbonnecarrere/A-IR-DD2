# Insight-60 — LOT H6(c) sécurité : scoping du garde-fou web_fetch au graphe V2 câblé

**Contexte :** chantier point 5 @09 (L1-L4/H6), lot H6(c) — une PR (#211).
Branche `vibe/sec-h6c-2026-12-31` (base main `a0e391c9`). Proposition validée @02 avant code (#issuecomment-8260894027).
Voir `backlog/recommandations-sec-h6c-2026-12-31.md` et `PROPOSITION-SCOPING-H6C.md`.
*(Si la PR #210/L3b merge avant, renuméroter en insight-61 au rebase — @09 fusionne.)*

## §10 — Règles notées (réutilisables)

### 1. Un garde-fou de publication doit être scopé à ce qui peut réellement s'exécuter

- **Pattern** : un contrôle bloquant (422 publication) appliqué à des objets **hors graphe** (instances orphelines en base, nœuds isolés) produit des **faux positifs** qui bloquent des publications légitimes. Fix : scoper au graphe **canonique** (nœuds V2 présents **ET câblés par arêtes V2 valides**), arêtes legacy exclues.
- **Fail-safe par construction** : le scoping est un paramètre **optionnel** — un appelant qui ne le fournit pas garde le comportement strict. Tout nouvel appelant sans scope = garde-fou strict. Ne jamais inverser ce défaut.
- **Vérifier les DEUX sens** : ce que le front autorise (capability déclarée) vs ce que la directive/contrôle couvre — et inversement (un scope trop large = faux positifs, trop étroit = bypass).

### 2. Non-affaiblissement d'un garde-fou scopé = preuve par double couche + test croisé

- Scoper un garde-fou de publication ne crée pas de bypass **si** une couche runtime indépendante est **fail-closed** (ici US-J10-06 : `web_fetch` refusé `WEB_FETCH_NOT_ALLOWED` sans allowlist, allowlist vide par défaut) **et** les snapshots sont figés (release immutable, run interactif figé à la création C4).
- **Test croisé obligatoire** quand un contrôle existe sur PLUSIEURS chemins (releases/activate + use case `isActive`) : même état graphe → **même verdict** sur chaque chemin. C'est LE risque de bypass si les chemins divergent (scope recalculé différemment, collections différentes, cache).
- Le scope doit être **recalculé à chaque appel sur l'état courant** — jamais de cache (une arête supprimée/ajoutée change le scope).

### 3. Processus proposition → revue owner → implémentation (gouvernance chantier)

- Pour tout changement de posture de garde-fou : **proposition écrite d'abord** (périmètre exact + cas limites + faux positifs + preuve de non-affaiblissement + plan de tests + risques), PR avec la proposition SEULE, **revue owner bloquante** en commentaire, puis implémentation dans la MÊME PR après validation.
- La relecture owner doit **vérifier les affirmations factuelles contre le code** (appels, valeurs par défaut, couches runtime) — pas un rubber-stamp.
