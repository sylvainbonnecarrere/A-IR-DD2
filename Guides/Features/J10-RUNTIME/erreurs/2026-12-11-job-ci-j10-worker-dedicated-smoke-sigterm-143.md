# Incident CI 2026-12-11 — job `j10-worker-dedicated` (runtime.yml) : smoke worker exit 143

## Symptôme

Run Runtime `48758924260` (head main `b2365fac`, merge #125) : job **J10 dedicated worker + load
(US-J10-11) = FAILURE**, étape « Smoke dedicated worker process » : `Process completed with exit
code 143` (= SIGTERM) après `kill -TERM "$worker_pid"; wait "$worker_pid"`. Les 4 suites de
tests du job passaient (14/14) — seul le smoke échouait.

## Cause racine

`$!` après `npx tsx src/scripts/j10WorkerMain.ts &` = PID du **wrapper npx**, pas du process node.
`kill -TERM` sur le wrapper → il meurt par SIGTERM (143) **sans forwarder le signal** au process
node enfant (tsx spawne un enfant). Le handler `process.on('SIGTERM')` de `j10WorkerMain.ts`
(n logged « arrêt demandé » + `process.exit(0)`) n'a donc jamais tourné.

## Correctif (commit sur main)

`pkill -TERM -f 'j10WorkerMain\.ts'` (cible tous les process dont la cmdline contient le script,
donc le node enfant avec le handler), boucle d'attente d'arrêt gracieux ≤ 20 s puis `kill -9` de
secours, `wait "$wrapper_pid" || true` (le 143 du wrapper n'est plus un critère), `cat` du log pour
debug, puis les deux greps d'assertion inchangés : `arrêt demandé` + `snapshot persisté`.

## Leçon

Dans un smoke CI de process lancé via `npx`/`tsx` en arrière-plan, ne JAMAIS supposer que `$!`
est le process applicatif : cibler par cmdline (`pkill -f`) et juger le résultat sur les **preuves
dans le log**, pas sur le code de sortie du wrapper.
