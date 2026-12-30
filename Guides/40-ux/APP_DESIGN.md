# Guide de Design pour l'Application Workflow Agentique

## 1. Introduction et Contexte Général
- **Description de l'Application** : Application desktop pour workflow agentique ludique, novateur et moderne. Facile à prendre en main, elle guide l'utilisateur à travers des flux interactifs de manière gamifiée et intuitive, favorisant l'exploration et la productivité sans surcharge cognitive. L'interface immersive renforce le sentiment de progression et d'accomplissement.
- **Objectifs du Design** : Créer une UX/UI splendide, attractive et hors du commun. Fusionner une énergie dynamique (néons vifs mais maîtrisés, effets lumineux subtils) avec un aspect futuriste spatial apaisant (espace infini, calme immuable). Prioriser la sobriété : les effets visuels guident sans distraire ni assommer l'utilisateur.
- **Plateforme Cible** : Desktop PC uniquement (Windows/Mac/Linux). Pas d'optimisation mobile (écrans trop petits pour la complexité du workflow). Responsivité obligatoire pour tailles d'écrans PC variées.

## 2. Références Visuelles Principales
- **Style Dynamique et Énergique** :
  - Interfaces slick et high-energy avec néons électriques (bleus intenses, rouges vifs, accents jaunes glow).
  - Reflets métalliques futuristes sur éléments interactifs (effet chrome poli, brillant).
  - Halos lumineux subtils (glow bleu laser ou néon) sur focus/hover/clic.
  - Effets de blur dynamique pour transitions et mouvements, simulant fluidité et vitesse sans excès.
  - Micro-interactions engageantes : trails lumineux sur drag, particules néon sur validation, light beams pour actions clés.
  - Tout reste sobre et efficace : effets servent uniquement à guider et à rendre l'expérience addictive.

- **Twist Futuriste Spatial** :
  - Fond cosmique apaisant (noirs profonds, gradients stellaires subtils, si demandées ajouter des reflets métal ou des étoiles discrètes).
  - Éléments holographiques : overlays laser, faisceaux lumineux, halos glowy inspirés d'interfaces spatiales high-tech.
  - Vue "galactique" pour la map du workflow : nœuds comme étoiles/constellations, connexions comme nébuleuses fluides.
  - Équilibre : énergie dynamique des néons + calme immuable de l'espace pour une immersion sereine et motivante.

- **Fusion Globale** : Reflets métalliques et lasers dynamiques sur fond spatial. Exemple : bouton focus = halo laser glow + reflet chrome sur gradient cosmique.

## 3. Principes de Design Visuel
- **Palette de Couleurs** :
  - Primaire : Bleu électrique néon (#00BFFF) pour accents futuristes et focus.
  - Secondaire : Rouge néon (#FF4500) pour actions/alertes, Jaune glow (#FFD700) pour highlights.
  - Neutres : Gris métallique (#A9A9A9 avec reflets), Noir cosmique (#000814) pour fonds apaisants.
  - Modes : Sombre (cosmique dominant) et Clair (fond subtil avec néons atténués). Utiliser hex pour précision.
- **Typographie** :
  - Principale : Font futuriste lisible (ex. Orbitron, Exo 2) pour titres et accents.
  - Secondaire : Font sobre et moderne (ex. Montserrat, Inter) pour textes corps.
  - Tailles scalables (rem/em) pour responsivité.
- **Icônes et Éléments Graphiques** :
  - Style vectoriel minimaliste avec reflets métalliques, glows et contours laser.
  - Animations : Scale + glow sur hover, fade-in avec blur subtil, trails sur mouvements.
- **Layouts Généraux** :
  - Dashboard central comme "carte galactique" interactive.
  - Sidebars fluides avec slide-in néon.
  - 60% espace négatif pour sobriété, 40% éléments interactifs avec effets ciblés.

## 4. Guidelines UX (Expérience Utilisateur)
- **Flux Utilisateur** :
  - Onboarding ludique et progressif.
  - Progression gamifiée : niveaux spatiaux, badges glowy, connexions visuelles fluides.
  - Intuitivité : auto-suggestions avec halos, feedback visuel immédiat (laser pulse sur succès).
  - Minimiser frictions : Fitts' Law (éléments larges/proches), gestures (drag pour lier tâches).
- **Immersion et Feedback** :
  - Micro-sons (laser subtils si demandé pour l'implémentation uniquement).
  - Personnalisation : thèmes "énergie" vs "espace calme".
- **Accessibilité** :
  - Contrastes WCAG, alternatives textuelles, support clavier complet.

## 5. Responsivité et Contraintes Techniques
- **Responsivité PC uniquement** :
  - Breakpoints :
    - Small (laptops 1024–1440px) : Layout compact, sidebars pliables.
    - Medium (1440–1920px) : Espacements équilibrés, map élargie.
    - Large/Ultrawide (>1920px) : Multi-colonnes, parallax spatial amplifié.
  - Techniques : Media queries, flex/grid, scalable units.
- **Performance** : Effets optimisés (CSS/WebGL si web). Pas de lag sur PC mid-range.
- **Outils** : Figma pour prototypes, Electron/React pour implémentation.

## 6. Règles Strictes
- Cohérence absolue avec ce guide.
- Prioriser sobriété et efficacité : effets = guidage, pas distraction.
- Design modulaire pour évolutions futures.
## 7. Matrice style par page / par élément — référence rapide pour les agents (2026-12-02)

**Règle simple** : une page = **un style dominant**, choisi dans ce tableau et **cité dans la PR**.
Les composants communs viennent de `Guides/40-ux/ELEMENTS.md` (ne pas les réinventer). En cas de doute
→ sobriété (60 % d'espace négatif, effets = guidage uniquement). Toute dérogation doit être justifiée.

| Page / zone | Style dominant | Tokens & composants de référence |
|---|---|---|
| **Canvas / carte workflow** | « Galactique » : fond cosmique, nœuds-étoiles, edges nébuleuses fluides | `#000814` fond ; poignées sphères lumineuses `components/workflow/NodeHandleSphere.tsx` ; lasso/edges selon `ELEMENTS.md` §canvas ; toolbar fixe (`RunControls` à gauche) |
| **Pages robots** (Archi `ArchiPrototypingPage`, Bos `BosWorkflowManagementPage`, Com `ComApiPage`/`ComConnectionsPage`/`ComDatabasesPage`, Phil `PhilDataPage`/`PhilFunctionsPage`, Tim `TimEventsPage`) | **HUD façon Blur** : fond cosmique + néons, indicateurs en périphérie, lisibilité max, micro-interactions rapides (hover glow, trails) | Chrome commun `RobotPageChrome.tsx` / `RobotPageRouter.tsx` (headers uniformes, note 2026-11-20) ; accents `#00BFFF` ; voir agent `@14-designer-blur` |
| **Modales** (config agent, médias workflow, settings, login) | Sobre néon : onglets `TabIconBlurNeon`, panneau verre teinté | Tons `ELEMENTS.md` : **blue** = onglets modale agent, **green** = contrôles run ; `#FF4500` alertes ; `#FFD700` highlights |
| **Boutons d'action primaires** | Halo laser + reflet chrome au hover/focus | `#00BFFF` glow focus ; transitions 0.25 s |
| **Formulaires LLM (J9-LLM)** | Modale sobre, pilotée par le `ModelDescriptor` (champs dynamiques) — aucun style gadget | Composant unique `<LLMConfigForm />` (`components/llm/`), variantes `full`/`compact` |
| **Chat / plein écran node** (`FullscreenChatModal`) | Fond cosmique, bulles sobres, glow sur envoi | `ELEMENTS.md` §FullscreenChatModal |
| **États loading / erreur / vide** | Jamais d'écran blanc : skeleton ou état explicite, erreur en `#FF4500` avec message i18n | i18n 8 langues, clés nommées |

**Organisation** : cette matrice est maintenue par `@14-designer-blur` (avec `@07-designer-ux` en revue
croisée). Toute nouvelle page ou tout nouveau composant partagé y ajoute UNE ligne avant merge.

## 8. Règles UX — page « Gérer vos workflows » (lot G1-G3, 2026-12-29)

- **G1 — Triggers/webhooks gérés UNIQUEMENT par TIM.** Le bloc « Triggers J10 »
  (`J10TriggersPanel`) ne doit JAMAIS être rendu sur la page Bos « Gérer vos
  workflows ». Les triggers sont gérés par Tim dans `TimEventsPage` /
  `TimSchedulingPage`. Ne pas supprimer `J10TriggersPanel` (encore utilisé par
  `TimEventsPage.tsx`).
- **G2 — Onglets sous le header.** Les pages de gestion à contenu multiple
  strukturent en onglets sous le header (modèle `PhilFunctionsPage`) :
  onglet par défaut + onglets secondaires avec **montage conditionnel** du
  contenu (la requête n'est lancée que si l'onglet est ouvert). Page Bos :
  « Mes workflows » (défaut, grille `WorkflowCard`) | « Supervision »
  (`LlmUsagePanel` — Usage LLM 30 jours).
- **G3 — Conformité des cartes aux états de publication.** Les cartes de la
  page Gestion affichent l'**état de cycle de vie** (diode discrète + libellé,
  `types/workflow/lifecycle.contract.ts` `LIFECYCLE_UI`) aligné sur la carte
  workflow, et un bouton **« Publier » ou « Désactiver » selon l'état** —
  jamais le bouton legacy « Activer l'automatisation ». Publier ≠ Activer
  (G1-02) : l'activation des triggers reste une étape distincte sur la carte
  canvas.
