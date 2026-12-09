import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const repoRoot = process.cwd();
const backendRoot = path.join(repoRoot, "backend");
const expectedVersion = "24.22.1";
const expectedEngineRange = ">=24.22.1 <25";
const backendSliceArgs = [
  "src/__tests__/runtimeWrappers.test.ts",
  "src/__tests__/execution-orchestrator.test.ts",
  "src/__tests__/legacy-tools-coexistence.test.ts",
  "--runInBand",
];

function fail(message) {
  throw new Error(`[ci:node25:runtime] ${message}`);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function readText(relativePath) {
  const absolutePath = path.join(repoRoot, relativePath);
  assert(existsSync(absolutePath), `Missing file: ${relativePath}`);
  return readFileSync(absolutePath, "utf8").trim();
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function runNodeScript(cwd, scriptPath, args = []) {
  const absoluteScriptPath = path.join(cwd, scriptPath);
  assert(
    existsSync(absoluteScriptPath),
    `Missing script: ${path.relative(repoRoot, absoluteScriptPath)}`,
  );

  execFileSync(process.execPath, [absoluteScriptPath, ...args], {
    cwd,
    stdio: "inherit",
  });
}

function verifyAnchors() {
  const rootPackage = readJson("package.json");
  const backendPackage = readJson("backend/package.json");

  // Hors CI (sandbox agent en Node 22, poste de dev) : le pin Node 24.22.1 ne peut pas
  // être satisfait localement — on avertit et on SKIP (exit 0) au lieu d'échouer :
  // l'enforcement reste strict en CI (CI=true, runner Node 24.22.1). 2026-12-08.
  if (process.version !== `v${expectedVersion}` && process.env.CI !== "true") {
    console.warn(
      `[ci:node25:runtime] SKIP hors CI : Node ${process.version} (pin ${expectedVersion} exigé uniquement en CI ; .nvmrc/.node-version/engines inchangés et vérifiés ci-dessous).`,
    );
    assert(
      readText(".nvmrc") === expectedVersion,
      `.nvmrc must stay pinned to ${expectedVersion}.`,
    );
    assert(
      readText(".node-version") === expectedVersion,
      `.node-version must stay pinned to ${expectedVersion}.`,
    );
    assert(
      rootPackage.engines?.node === expectedEngineRange,
      `package.json engines.node must be ${expectedEngineRange}.`,
    );
    assert(
      backendPackage.engines?.node === expectedEngineRange,
      `backend/package.json engines.node must be ${expectedEngineRange}.`,
    );
    return { skippedRuntime: true };
  }
  assert(
    process.version === `v${expectedVersion}`,
    `Expected Node v${expectedVersion}, received ${process.version}.`,
  );
  assert(
    readText(".nvmrc") === expectedVersion,
    `.nvmrc must stay pinned to ${expectedVersion}.`,
  );
  assert(
    readText(".node-version") === expectedVersion,
    `.node-version must stay pinned to ${expectedVersion}.`,
  );
  assert(
    rootPackage.engines?.node === expectedEngineRange,
    `package.json engines.node must be ${expectedEngineRange}.`,
  );
  assert(
    backendPackage.engines?.node === expectedEngineRange,
    `backend/package.json engines.node must be ${expectedEngineRange}.`,
  );
}

function main() {
  console.log("[ci:node25:runtime] verifying Node 24 anchors");
  const anchors = verifyAnchors();
  if (anchors?.skippedRuntime) {
    console.log(
      "[ci:node25:runtime] SKIP hors CI : ancres (pin fichiers + engines) vérifiées, exécution runtime Node 24 ignorée localement",
    );
    return;
  }

  console.log("[ci:node25:runtime] running readiness report");
  runNodeScript(repoRoot, "scripts/prepare-node25-validation.mjs", [
    expectedVersion,
  ]);

  console.log(
    "[ci:node25:runtime] running backend workspace and sandbox verification slice",
  );
  runNodeScript(backendRoot, "node_modules/jest/bin/jest.js", backendSliceArgs);

  console.log("[ci:node25:runtime] Node 24 runtime verification succeeded");
}

main();
