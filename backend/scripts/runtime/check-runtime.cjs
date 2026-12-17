#!/usr/bin/env node

const {
  runtimeImages,
  parseArgs,
  printOutput,
  summarizeStatus,
  buildTextReport,
  inspectDockerState,
  inspectAppConfig,
  imageExists,
  verifyRuntimeImage,
} = require('./runtime-utils.cjs');

async function main(argv = process.argv) {
  const flags = parseArgs(argv);
  const useJson = flags.has('--json');

  const appConfig = await inspectAppConfig();
  const dockerState = await inspectDockerState();
  const imageResults = [];

  for (const spec of runtimeImages) {
    const exists = dockerState.available ? await imageExists(spec.image) : false;
    if (!exists) {
      // Image absente = runtime non prêt pour l'exécution, mais NON bloquant pour
      // le diagnostic de configuration (Gate 0) : build via runtime:setup.
      // Une image PRÉSENTE mais non vérifiée reste unhealthy (exit 1).
      imageResults.push({
        label: spec.label,
        status: 'degraded',
        summary: dockerState.available
          ? `${spec.image} absente (non bloquante — build via runtime:setup)`
          : `${spec.image} non vérifiée (Docker indisponible)`,
        verified: false,
      });
      continue;
    }

    const verification = await verifyRuntimeImage(spec);
    imageResults.push({
      label: spec.label,
      status: verification.verified ? 'healthy' : 'unhealthy',
      summary: verification.verified ? `${spec.image} vérifiée` : `${spec.image} non vérifiée`,
      detail: verification.verified ? verification.output : verification.detail,
      verified: verification.verified,
    });
  }

  const dockerComponentStatus = !dockerState.available ? 'degraded' : dockerState.executionReady ? 'healthy' : 'unhealthy';

  const appComponents = [
    {
      label: `Mode runtime (${appConfig.mode})`,
      status: appConfig.coherent ? 'healthy' : 'unhealthy',
      summary: `effectHandlers=${appConfig.effectHandlers}, workerMode=${appConfig.workerMode}, storageRoot writable=${appConfig.storageWritable}, mongo=${appConfig.mongo.status}${appConfig.mongo.version ? ` ${appConfig.mongo.version}` : ''}, migration010=${appConfig.mongo.migration010 === undefined ? 'n/a' : appConfig.mongo.migration010}`,
    },
    ...appConfig.problems.map((problem) => ({
      label: 'Config applicative',
      status: 'unhealthy',
      summary: problem,
    })),
  ];

  const components = [
    {
      label: 'Docker CLI',
      status: dockerComponentStatus,
      summary: dockerState.available
        ? `Docker disponible (${dockerState.version || 'version inconnue'})`
        : `${dockerState.detail} — dégradé hors CI, non bloquant`,
    },
    ...appComponents,
    ...imageResults.map((result) => ({
      label: result.label,
      status: result.status,
      summary: result.summary,
    })),
  ];

  const status = summarizeStatus(components);
  const payload = {
    status,
    app: appConfig,
    docker: dockerState,
    images: imageResults,
  };
  printOutput(useJson ? payload : buildTextReport('Runtime check', status, components), useJson);

  // US-EZIM-G0-01 : exit 1 si la configuration applicative est incohérente avec
  // le mode déclaré (ex. dedicated sans wired), si Docker est disponible mais
  // l'exécution n'est pas prête, ou si une image PRÉSENTE n'est pas vérifiée.
  // Docker absent hors CI ou images absentes = dégradé non bloquant.
  const imagesBlocking =
    dockerState.available && (!dockerState.executionReady || imageResults.some((result) => result.status === 'unhealthy'));
  return imagesBlocking || !appConfig.coherent ? 1 : 0;
}

if (require.main === module) {
  main()
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error) => {
      console.error(`Runtime check: ${error.message}`);
      process.exitCode = 1;
    });
}

module.exports = { main };
