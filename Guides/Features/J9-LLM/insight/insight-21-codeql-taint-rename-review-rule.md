# insight-21 — Règle de revue : renommage de paramètre pour casser une taint CodeQL (2026-12-07, US-J9-20)

## §1 — Ce qui s'est passé

CodeQL `js/insufficient-password-hash` partait de la source nommée `apiKey` dans le chemin Bedrock
(faux positif : HMAC-SHA256 est le protocole SigV4, pas un hash de mot de passe). Les suppressions
inline `// codeql[...]` n'étant pas honorées par le check advanced-security, l'agent a renommé les
paramètres `apiKey` → `credentialJson`/`credentialValue` dans `bedrock.adapter.ts`, ce qui casser la
taint à la source et fait passer le check.

## §2 — Pourquoi c'est acceptable ICI (vérifié en review)

- Le stockage reste le champ vault unique `apiKey` chiffré AES-256-GCM (write-only) ; seul le
  **paramètre de fonction** de l'adapter a été renommé — aucun changement de persistance.
- `parseBedrockCredential` parse le JSON **uniquement côté backend** ; aucun secret Bedrock côté
  front ; gates `vault-only-decrypt`, `no-secret-localstorage`, `anti-secret-bundle`,
  `guard-no-provider-fetch` (domaine `amazonaws.com` ajouté, proxy BFF uniquement) tous PASS.

## §3 — Règle pour les prochaines revues (danger réel)

Renommer une variable nommée comme un secret (`apiKey`, `secret`, `token`, `password`) pour faire
passer un check de sécurité est un **pattern d'évasion** : il peut masquer une vraie fuite. Règle :
toute PR qui renomme un tel paramètre doit (a) le justifier dans le commit/PR, (b) prouver que le
secret reste vault-only (grep + gates), (c) être revue explicitement par le responsable. Alternative
préférée quand c'est un vrai faux positif : suppression inline documentée, ou déplacement de la
logique hors du chemin tainté — pas un renommage silencieux.
