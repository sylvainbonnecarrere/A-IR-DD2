# SECURITE / erreurs — consigne

Déposer ici **toute erreur rencontrée** pendant la feature J8-SEC (Zero-Secret Browser) :
dumps CI, échecs de tests, conflits de merge, comportements inattendus, faux positifs des
gardes-fous (anti-secret, audit-gate…), par n'importe quel agent, le responsable ou l'architecte.

Format conseillé : `erreurs/<date>-<sujet>.md` (ou `.txt` pour un dump brut) avec :
- contexte (branche, commit/description, commande exacte) ;
- erreur observée (log/collé) ;
- cause racine si connue ;
- résolution appliquée (ou lien vers la résolution), et si l'erreur est résolue → marquer RÉSOLU en tête.

Référence : `Guides/Features/REFONTE/erreurs/` (même pratique : `resolution-audit-gate.md`, `secUpdate.md`…).
