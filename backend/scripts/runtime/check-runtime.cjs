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
      imageResults.push({
        label: spec.label,
        status: dockerState.available ? 'unhealthy' : 'degraded',
        summary: dockerState.available ? `${spec.image} absente` : `${spec.image} non vérifiée (Docker indisponible)`,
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
  // le mode déclaré (ex. dedicated sans wired), ou si Docker disponible mais
  // images non vérifiées. Docker absent hors CI = dégradé non bloquant.
  const imagesBlocking = dockerState.available && (!dockerState.executionReady || imageResults.some((result) => !result.verified));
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
