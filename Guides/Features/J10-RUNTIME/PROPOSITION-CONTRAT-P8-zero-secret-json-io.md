# Proposition de contrat zero-secret — Aperçu JSON I/O (P8, arbitrage N)

**Statut :** PROPOSITION — à soumettre à **@02-securite** pour validation AVANT
implémentation (arbitrage N acté par @09, gate Jalon 4 §3).
**US concernée :** US-J10-E13 (onglet 2 « Par node » de BOS → Monitoring Live).
**Règle non négociable :** le caviardage/troncature doit être appliqué **côté
backend AVANT sérialisation HTTP** — jamais côté navigateur (zero-secret).

## 1. Contexte

L'onglet 2 de Monitoring Live doit afficher, par node, un **aperçu JSON I/O**
(entrées/sorties des exécutions) pour le debug. Ce payload peut contenir des
données sensibles (clés API, tokens, PII). Le contrat ci-dessous fige les
plafonds de taille et la liste des clés sensibles caviardées **côté backend**.

## 2. Contrat proposé

### 2.1 Endpoint

`GET /api/j10/workflows/:workflowId/runs/:runId/nodes/:nodeId/io-preview`
(ou champ additif sur la trace existante) — requireAuth + ownership + rate limiter.

### 2.2 Plafonds de taille (côté backend, avant sérialisation)

| Champ | Plafond | Comportement au-delà |
|---|---|---|
| Taille totale du JSON I/O | **16 Ko** | Truncated : `truncated: true`, queue retirée |
| Taille par entrée/sortie node | **4 Ko** | Truncated par nœud |
| Nombre d'entrées/sorties listées | **50** | `truncated: true` |
| Profondeur d'imbrication | **5 niveaux** | Au-delà : `[max depth]` |

Réponse whitelistée :
```ts
{
  runId: string;
  nodeId: string;
  inputs: unknown;   // caviardé + tronqué
  outputs: unknown;  // caviardé + tronqué
  truncated: boolean;
  redactions: string[]; // clés caviardées (noms seulement, jamais valeurs)
}
```

### 2.3 Liste des clés sensibles caviardées (backend)

Caviardage par **correspondance de chemin pointillé** (récursif) :

```
apiKey, api_key, api-key, accessToken, access_token, refreshToken,
authorization, token, secret, password, passwd, pwd,
secretKey, privateKey, private_key, clientSecret, client_secret,
webhookSecret, webhook_secret, x-api-key, x-j10-signature,
cookie, set-cookie, bearer
```

Valeur caviardée : `"[REDACTED]"`. Les **noms** des clés caviardées sont
listés dans `redactions` (jamais les valeurs).

### 2.4 Tests backend bloquants (requis avant implémentation UI)

- [ ] Payload contenant `apiKey`/`authorization`/`token` → valeurs remplacées
  par `[REDACTED]` dans la réponse HTTP, `redactions` liste les clés
- [ ] Payload > 16 Ko → `truncated: true`, queue retirée
- [ ] Payload imbriqué > 5 niveaux → `[max depth]`
- [ ] Aucun secret ne transite dans la réponse sérialisée (scan du body)
- [ ] 403/404 si workflow d'un autre utilisateur / run inconnu

## 3. Points à valider par @02

1. Les plafonds de taille (16 Ko / 4 Ko / 50 entrées / 5 niveaux) sont-ils
   adaptés ?
2. La liste des clés sensibles est-elle complète (ajouts/retraits) ?
3. Le caviardage par chemin pointillé récursif couvre-t-il les cas ?
4. La route proposée est-elle conforme aux conventions J10 ?

## 4. Références

- Arbitrage **N** (gate Jalon 4 §3) : contrat zero-secret figé avec @02 avant
  implémentation.
- Référentiel v3 §9 **P8** : troncature + caviardage **côté backend avant
  sérialisation HTTP**, jamais dans le navigateur.
- Zero-secret (AGENTS.md invariant 4) : jamais de secret exposé au navigateur
  (réponse API, log, événement WS, bundle).
