# Prompt Vibe — Handoff chantier sécurité : lot suivant L4 (pare-feu egress staging, ops)

> **PRÊT — à lancer après merge de la PR lot L2** (JWT localStorage → cookie HttpOnly).
> **Agents :** @04-cicd-installation (owner, ops) + @09 (verdict). Revue @02-sécurité.
> Une branche = une PR = une session ; L4 est **purement ops** (hors PR code) : 2 commandes
> séparées sur le poste staging, puis vérification, puis prod en fenêtre.

## 0. État de départ

- **Lots L1, H6(a,b), L3, L2 livrés** (PR #205, #207, #208, PR L2) : zero-secret navigateur (vault
  write-only + **JWT en cookie HttpOnly**, plus de `auth_data_v1` en localStorage), CSP
  bloquante en prod, routes local-llm/lmstudio en requireAuth.
- L3b (scoping `connect-src` ws:/wss:) = lot séparé, revue @02 obligatoire.

## 1. Mission — LOT L4 UNIQUEMENT : pare-feu egress sur l'hôte gateway **staging**

1. Sur le poste staging, hôte gateway : `sudo backend/docker/gateway-egress-setup.sh` ;
2. **Commande séparée** : `sudo backend/docker/gateway-egress-setup.sh --check` (vérification) ;
3. Restart du gateway docker ;
4. Rejouer le runbook QA L3 §7 (Guides/50-operations/) pour valider que les flux autorisés
   (providers LLM cloud via proxy BFF, webhooks sortants signés) passent toujours ;
5. Si vert : planifier la même procédure en **prod** en fenêtre (runbook-j10-12-egress §3/§4/§7).

## 2. Contraintes

- Aucune modification de code dans ce lot ; si le script doit évoluer, PR dédiée avec revue @02.
- Zéro secret dans les logs/commandes ; ne jamais commiter de règle contenant une IP/credential.
- CI verte requise sur la branche de doc/suivi associée ; verdict @09 avant application en prod.

## 3. Livrables

1. Rapport d'exécution staging (`--check` output) dans `Guides/50-operations/` (runbook §7) ;
2. Ligne L4 cochée dans `launch-point5-securite-l1-l4-h6.md` + `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` ;
3. Mise à jour de `j10-backlog.md` §10 (une ligne).

## 4. Fin de chantier

L1–L4 + H6 + L3b soldés → revue groupée @02/@03/@10 + synthèse pour débloquer le chantier
COM/MCP (rapport §4.3/§4.4/§4.9).
