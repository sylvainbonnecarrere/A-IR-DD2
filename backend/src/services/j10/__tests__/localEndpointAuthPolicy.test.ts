/**
 * L1-3b (chantier sécurité 2026-12-31) — fail-closed bootstrap :
 * `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` est OBLIGATOIRE en mode `dedicated`
 * (routes endpoints locaux en requireAuth). En `embedded`, non exigée.
 */
import { assertLocalEndpointsAuthEnv } from '../localEndpointAuthPolicy';

describe('localEndpointAuthPolicy — L1-3b (LOCAL_ENDPOINTS_REQUIRE_AUTH en dedicated)', () => {
  it('dedicated + variable absente → throw (fail-closed)', () => {
    expect(() => assertLocalEndpointsAuthEnv({ J10_WORKER_MODE: 'dedicated' } as NodeJS.ProcessEnv)).toThrow(
      /LOCAL_ENDPOINTS_REQUIRE_AUTH=true est obligatoire/,
    );
  });

  it('dedicated + variable à true → OK', () => {
    expect(() =>
      assertLocalEndpointsAuthEnv({ J10_WORKER_MODE: 'dedicated', LOCAL_ENDPOINTS_REQUIRE_AUTH: 'true' } as NodeJS.ProcessEnv),
    ).not.toThrow();
  });

  it('dedicated + variable à une autre valeur → throw', () => {
    expect(() =>
      assertLocalEndpointsAuthEnv({ J10_WORKER_MODE: 'dedicated', LOCAL_ENDPOINTS_REQUIRE_AUTH: 'false' } as NodeJS.ProcessEnv),
    ).toThrow();
  });

  it('embedded + variable absente → OK (non exigée en embedded)', () => {
    expect(() => assertLocalEndpointsAuthEnv({ J10_WORKER_MODE: 'embedded' } as NodeJS.ProcessEnv)).not.toThrow();
  });

  it('NODE_ENV=production sans J10_WORKER_MODE → dedicated résolu → throw si variable absente', () => {
    expect(() => assertLocalEndpointsAuthEnv({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow();
    expect(() =>
      assertLocalEndpointsAuthEnv({ NODE_ENV: 'production', LOCAL_ENDPOINTS_REQUIRE_AUTH: 'true' } as NodeJS.ProcessEnv),
    ).not.toThrow();
  });
});
