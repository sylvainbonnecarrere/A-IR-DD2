# Guides A-IR-DD2

> Documentation complète pour comprendre rapidement l'architecture et l'UX du système.

## 🗂️ Index rapide (ajouté en P5-a, 2026-12-30)

- **[SYNTHESE-HISTORIQUE-ET-DECISIONS.md](./SYNTHESE-HISTORIQUE-ET-DECISIONS.md)** — synthèse vivante des anciens documents archivés : sujet → statut actuel vérifié → doc vivante (décision record P5-a).
- **[90-archive/](./90-archive/)** — documents historiques déplacés par `git mv` (rien n'est supprimé) : `INVENTAIRE.md` (inventaire des 299 .md, P1) + 22 documents « historique ancien » archivés en P5-a, chacun avec en-tête `statut: historique`.
- **[../docs/index.md](../docs/index.md)** — documentation **utilisateur** (publique) : installation, tutoriels, fonctionnalités, glossaire, dépannage.
- Dossiers par sujet (P5-b lots 3a/3d, 2026-12-30) : `00-vue-d-ensemble/` (lot 3a, PR séparée), `30-securite/` (ex-`Features/SECURITE`), `40-ux/` (ex-`Guides/UX`), `50-operations/` (runbooks), `60-suivi/` (ex-`Guides/TODO`), `70-insights/` (ex-`Guides/INSIGHTS`). Reste sous `Features/` : J9-LLM, J10-RUNTIME, MEDIAS, TOOLS, REFONTE, INFRA-MONGOOSE-9, J11-MEDIAS — déplacements restants = lots 3b/3c (à l’étude, PR #194).

## Contenu détaillé

### 🎨 [UX_FEATURES_GUIDE.md](./40-ux/UX_FEATURES_GUIDE.md)
**Guide de référence UX et Fonctionnalités**

Couvre :
- Vue d'ensemble de l'interface (Sidebar V2, Canvas, Nœuds agents)
- Système de capabilities LLM
- Workflows utilisateur détaillés (création agent, génération d'images, chat)
- Système de traduction i18n (6 langues : de, en, es, fr, pt, ua — vérifié 2026-12-30)
- Style gaming et animations
- Pages spécialisées des 5 robots (Archi, Bos, Com, Phil, Tim)
- Sécurité et gouvernance
- Checklist onboarding agent IA

**Public cible** : Designers, Product Managers, Agents IA découvrant le projet

---

### 🏗️ [ARCHITECTURE_GUIDE.md](./00-vue-d-ensemble/ARCHITECTURE_GUIDE.md)
**Guide de référence Architecture SOLID & LLM**

Couvre :
- Architecture Domain-Driven Design (Design vs Runtime domains)
- Principes SOLID appliqués (S-O-L-I-D avec exemples)
- Patterns de conception (Factory, Strategy, Observer, Adapter)
- Gestion multi-LLM avec dispatcher centralisé
- Spécificités par provider (OpenAI, Gemini, Anthropic, DeepSeek, LMStudio, etc.)
- Structure des stores Zustand (Design & Runtime)
- Workflow d'exécution des tools Python
- Gouvernance et sécurité (creator_id, whitelist, sanitization)
- Organisation des fichiers
- Stratégie de testing (Vitest, Playwright)
- Optimisations performance

**Public cible** : Développeurs, Architectes logiciels, Agents IA travaillant sur le code

---

### 🧰 [Features/TOOLS/README.md](./Features/TOOLS/README.md)
**Synthèse Plan 1 Tools - 12 livrables et glossaire**

Couvre :
- Synthèse des 12 jalons/livrables du Plan 1 Tools
- Vocabulaire normatif `workspace / build / run / runtime / registry / output / health`
- Termes ambigus ou faux à purger
- Fichiers pivot à relire pour assimiler rapidement le chantier

**Public cible** : Architectes, Développeurs, Agents IA travaillant sur le chantier Tools

---

## 🎯 Utilisation

### Pour les Agents IA

**Lecture recommandée dans l'ordre** :

1. **Découverte** : `UX/UX_FEATURES_GUIDE.md` → Comprendre ce que fait l'application
2. **Architecture** : `00-vue-d-ensemble/ARCHITECTURE_GUIDE.md` → Comprendre comment c'est construit
3. **Documentation complémentaire** :
   - `60-suivi/` (ex-TODO/) + backlogs de jalon (`Features/J10-RUNTIME/backlog/`) → Vision roadmap vivante
   - `../types.ts` → Contrats de données
   - `Features/J9-LLM/README.md` → Catalogue et compatibilité LLM

### Pour les Développeurs Humains

**Quick Start** :
- Lire `UX/UX_FEATURES_GUIDE.md` section "Workflows Utilisateur"
- Consulter `00-vue-d-ensemble/ARCHITECTURE_GUIDE.md` sections "SOLID" et "Gestion Multi-LLM"
- Explorer le code avec la carte mentale de l'architecture

**Contribuer** :
- Suivre les principes SOLID documentés
- Respecter la séparation Design/Runtime domains
- Tester avec capabilities-driven rendering

---

## 🔄 Maintenance

Ces guides sont **vivants** et doivent être mis à jour à chaque changement architectural majeur :

- ✅ Ajout nouveau LLM → Mettre à jour section "Spécificités LLM"
- ✅ Nouveau robot → Mettre à jour tableau 5 robots + page spécialisée
- ✅ Nouveau pattern → Documenter dans section "Patterns de Conception"
- ✅ Refactoring stores → Mettre à jour "Structure des Stores"

**Dernière mise à jour** : 13 novembre 2025  
**Responsable maintenance** : ARC-1 (Agent IA Architecte)

---

## 📞 Ressources Complémentaires

### Documentation Projet
> Note (P5-b, 2026-12-30) : les anciens documents `../documentation/` (plan de jalons, analyse initiale, spec N8N, rapport compatibilité LLM) **n'existent plus dans le dépôt** — liens morts supprimés. Références vivantes :
- [Roadmap / reste à faire](../Guides/60-suivi/J10-RUNTIME-reste-a-faire.md)
- [Backlog J10 (jalons et gates)](./Features/J10-RUNTIME/backlog/j10-backlog.md)
- [Catalogue LLM (J9)](./Features/J9-LLM/README.md)
- [Guide d'architecture](./00-vue-d-ensemble/ARCHITECTURE_GUIDE.md)

### Code Source Clé
- [Types centralisés](../types.ts)
- [Catalogue LLM (backend)](../Guides/Features/J9-LLM/README.md) — `GET /api/llm/models` ; modèles locaux : `services/lmStudioModelCatalog.ts`
- [Navigation robots](../data/robotNavigation.ts)
- [Store Design](../stores/useDesignStore.ts)
- [Store Runtime](../stores/useRuntimeStore.ts)

### Backend
- [Server Express](../backend/src/server.ts)
- [Python Executor](../backend/src/pythonExecutor.ts)
- [Config Whitelist](../backend/src/config.ts)

---

**Note** : Ces guides sont optimisés pour la lecture par des agents IA. Ils utilisent des structures Markdown riches (tableaux, code blocks, listes) pour faciliter le parsing et la compréhension contextuelle.
