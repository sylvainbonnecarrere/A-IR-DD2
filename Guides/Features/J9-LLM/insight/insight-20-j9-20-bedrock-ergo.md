# insight-20 — US-J9-20 : Provider Amazon Bedrock (Ergo) — pistes et pièges (2026-12-07)

## §1 — SigV4 sans SDK : décision et preuve

Le backlog évoquait `@aws-sdk/client-bedrock-runtime`, mais ce package **n'est pas installé**
(seul `@aws-sdk/client-s3` l'est) et la règle repo interdit d'ajouter une dépendance sans
justification. Choix retenu : SigV4 natif `node:crypto` (`backend/src/services/llm/adapters/sigv4.ts`).

- **Preuve** : test golden contre le **vecteur officiel de la doc AWS** (IAM `ListUsers`,
  2015-08-30T12:36:00Z, `AKIDEXAMPLE`) → signature `5d672d79…f2b5d7` exacte
  (`bedrock.adapter.test.ts`). Piège : le vecteur doc ne signe PAS `x-amz-content-sha256`
  (header obligatoire S3 uniquement) → option `includeContentSha256Header: false` pour le
  test ; par défaut le header est émis+signé (recommandé Bedrock).
- **Piège `x-amz-date`** : `toISOString().slice(11,19)` conserve les `:` (`12:36:00`) → il faut
  `replace(/:/g,'')` (bug attrapé par le golden).

## §2 — ConverseStream = binaire EventStream, pas du SSE

La réponse `converse-stream` n'est PAS du `data: {...}` : c'est le format binaire Amazon
EventStream (frames `totalLen|headersLen|preludeCRC|headers|payload|messageCRC`). Décodeur
minimal dans `sigv4.ts` (`decodeEventStreamFrames`, CRC32 vérifiés). Conséquence : un copier-
coller du parsing SSE des autres adapters ne marche pas — toujours tester avec des frames
encodées (helper `eventStreamFrame` dans le test).

## §3 — Credential vault = un seul champ `apiKey`

Le contrat vault stocke UNE chaîne par (userId, provider). Pour Bedrock (qui a besoin de
accessKeyId + secret + region), la credential est un **JSON** sérialisé dans ce champ :
`{"accessKeyId":"…","secretAccessKey":"…","sessionToken?":"…","region":"us-east-1"}`.
- Parsé UNIQUEMENT côté backend (`parseBedrockCredential`) ; invalide → `PROVIDER_KEY_INVALID`
  avant tout appel réseau ; jamais de valeur de secret dans les messages d'erreur.
- `maskedHint` = préfixe `aws-` + 4 derniers cars du JSON (ex. `aws-…-1"}`) — opaque mais
  conforme au contrat (≤ 24 cars, jamais la valeur).
- `KEY_FORMAT_PATTERNS['Amazon Bedrock']` = pattern JSON (filet de sécurité ; le vrai check
  est `adapter.validateKey` = `ListFoundationModels` signé).

## §4 — Ergo : faits vérifiés doc AWS publique (2026-12-07)

- In-Region **non supporté** : l'id de base `amazon.ergo-1.0` renvoie 400 → on curate les
  **profils d'inférence** `global.amazon.ergo-1.0` ($1/$3) et `us.amazon.ergo-1.0` ($1.10/$3.30).
- 1M ctx (1 048 576), max out 131 072, **texte uniquement** (vision=false), reasoning
  **toujours actif** : `reasoningEffort: 'none'` → 400 amont → le descripteur n'offre que
  low/medium/high et `reasoningEffort` réglé désactive `temperature` (règle descripteur).
- Bedrock : tool use, structured outputs, prompt caching, web search serveur, streaming OK.
- Nova (pro/lite/micro) : ctx 300K/300K/128K ; max out conservateur 5 000 (sources publiques
  divergent 5K–10K pour Pro — sous-déclarer est sans risque, sur-déclarer provoquerait des 400).

## §5 — Zéro-secret / garde-fous

- Domaine `amazonaws.com` ajouté à `guard-no-provider-fetch.mjs` (PASS + self-test OK) :
  AUCUN `amazonaws.com` dans les sources front (vérifié grep) — appelsuniquement via le BFF.
- `vault-only-decrypt`, `no-secret-localstorage`, `hasForbiddenSecretKey` intacts.
- Côté UI, la saisie de la credential Bedrock se fait dans le champ clé générique (JSON) :
  pas de `if provider` ajouté (preuve grep dans `tests/unitaires/bedrock.j9-20.test.ts`).

## §6 — Reste à faire (J10+)

- Le catalogue dynamique Bedrock (`ListFoundationModels`) liste les **foundation models** ;
  les profils d'inférence cross-region (`ListInferenceProfiles`) ne sont pas encore fusionnés
  (les deux profils Ergo sont curatés à la place).
- Converse n'accepte que des `bytes` pour image/document : les sources `url` passent en
  marqueur texte conservateur (aucun fetch serveur d'URL arbitraire = pas de SSRF).
- `reasoningContent.redactedContent` ignoré (pas de chunk dédié dans le contrat unifié).
