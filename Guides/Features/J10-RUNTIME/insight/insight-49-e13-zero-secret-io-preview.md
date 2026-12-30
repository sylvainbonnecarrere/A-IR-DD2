# Insight-49 — US-J10-E13 : onglet 2 Monitoring Live + ZeroSecretSerializer (P8, arbitrage N)

**Contexte :** Jalon 4, chantier P8/E13. Contrat figé
`Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md`
(amendement A1-A4, plafonds actés `a1f4f314` : **16 Ko absolu total / 4 Ko
par entrée/sortie / 512 car./champ / profondeur 5 / 50 clés/objet / 20
él./tableau**).

## Règles notées (réutilisables)

### Ordre non négociable : caviarder → tronquer → sérialiser

1. **Un secret tronqué reste un secret** : le caviardage (denylist de clés +
   scan de valeurs) DOIT précéder la troncature. Test bloquant §3.3 : secret
   placé après la position de troncature d'un payload géant → absent de la
   réponse (prouve l'ordre).
2. **Fail closed** : si la sanitisation échoue → erreur typée
   `500 ZEROSECRET_PREVIEW_UNAVAILABLE`, JAMAIS le payload brut (§0.6).
3. **Marge de troncature** : tronquer à `plafond - marge` (128 octets) pour
   laisser de la place au marqueur « …[tronqué] » + quotes JSON — sinon le
   previewSize dépasse légèrement le plafond absolu.

### Denylist de clés vs scan de valeurs

4. **Denylist de clés** (substring case-insensitive) ne suffit PAS : un secret
   peut être écho dans un message LLM ou un résultat d'outil SANS clé
   sensible. D'où le **scan de valeurs** (§2.2) : motifs regex `sk-…`,
   `Bearer …`, PEM, `AKIA…`, `ghp_…`, `xox…`, JWT, URLs `://user:pass@`.
5. **Test des deux canaux** : clés à tous niveaux (racine/imbriqué/tableau)
   ET valeurs en champ anodin / message LLM / résultat tool.

### Annexe A — transcript brut (vigilance @02)

6. **NE JAMAIS réutiliser `machineSnapshot.transcript` brut** de
   `GET /runs/:runId` pour alimenter un aperçu I/O — il peut contenir des
   secrets en valeur sérialisés sans sanitisation visible. L'endpoint
   io-preview utilise les **events sanitizés via le sanitizer partagé**.
7. **La route GET /runs/:runId N'EST PAS modifiée dans cette PR** — correctif
   lecture (appliquer le sanitizer partagé à la sérialisation du transcript)
   en PR séparée APRÈS E13, séquencement à trancher avec @03. Point documenté
   dans l'annexe A du contrat.

### Taxonomie ZEROSECRET_* (§4)

8. **Codes stables** (`ZEROSECRET_REDACTED_KEY`, `_REDACTED_VALUE`,
   `_TRUNCATED`, `_STRUCTURE_LIMIT`, `_SOURCE_UNSANITIZED`,
   `_SANITIZATION_FAILED`, `_PREVIEW_UNAVAILABLE`) — tout ajout = amendement
   du contrat + test dans la même PR.
9. **Logs métadonnées SEULES** : runId, nodeId, code, NOM de la clé (jamais sa
   valeur), tailles original/preview. Côté serveur uniquement, jamais d'evento
   WS vers le navigateur avec le détail.

### Tests backend bloquants §3

10. Les tests du sanitizer (`zeroSecretSerializer.test.ts`, 13 tests) couvrent :
    clés à tous niveaux, secrets en valeur (tous motifs), troncature +
    test d'ordre, compteurs, profondeur/tableaux/objets bornés, fail closed,
    pas de payload brut. **Verts en CI avant merge E13.**

## Fichiers (US)

- `backend/src/services/j10/zeroSecretSerializer.service.ts` — sanitizer
  partagé (denylist, scan valeurs, ordre, plafonds, fail closed, taxonomie).
- `backend/src/routes/j10WorkflowRuns.routes.ts` — endpoint
  `GET /runs/:runId/nodes/:nodeId/io-preview` (requireAuth + rateLimiter +
  ownership 403/404 anti-oracle). GET /runs/:runId NON modifié (annexe A).
- `backend/src/services/j10/__tests__/zeroSecretSerializer.test.ts` — 13 tests
  bloquants §3.
- `components/bos/J10NodeIoPreview.tsx` — onglet 2 : tableau par node +
  aperçu I/O caviardé + métadonnées transparentes.
- `components/bos/BosMonitoringLivePage.tsx` — onglet 2 remplacé (placeholder
  → J10NodeIoPreviewPanel).
- `services/j10RuntimeService.ts` — type `J10NodeIoPreview` +
  `getNodeIoPreview`.
- `Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` —
  contrat figé + amendement §1 (plafonds actés A1-A4).
