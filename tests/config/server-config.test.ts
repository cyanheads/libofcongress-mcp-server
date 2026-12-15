/**
 * @fileoverview Regression guard for the config-cache seed race — the mocked test
 * suite injects LOC_REQUEST_DELAY_MS=0 via vitest `env` so it lands before any module
 * seeds getServerConfig()'s module-level `??=` cache. If this reads the 3100ms default,
 * the override regressed and the whole suite silently pays live request pacing (~137s).
 * @module tests/config/server-config.test
 */

import { resetConfig } from '@cyanheads/mcp-ts-core/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getServerConfig } from '@/config/server-config.js';

describe('server-config in the test environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetConfig();
    vi.resetModules();
  });

  it.each([
    [undefined, 'libofcongress-mcp-server/8.4.2'],
    ['LOC reader/9.9', 'LOC reader/9.9'],
  ] as const)('uses the version or LOC_USER_AGENT=%s', async (value, expected) => {
    vi.stubEnv('LOC_USER_AGENT', value);
    vi.resetModules();
    const server = await import('@/config/server-config.js');
    resetConfig({ MCP_SERVER_VERSION: '8.4.2' });
    expect(server.getServerConfig().userAgent).toBe(expected);
  });

  it.each([
    [undefined, true],
    ['true', true],
    ['false', false],
  ] as const)('parses LOC_CLAMP_LIMITS=%s', async (value, expected) => {
    vi.stubEnv('LOC_CLAMP_LIMITS', value);
    vi.resetModules();
    const config = await import('@/config/server-config.js');
    expect(config.getServerConfig().clampLimits).toBe(expected);
  });

  it('rejects invalid LOC_CLAMP_LIMITS settings', async () => {
    vi.stubEnv('LOC_CLAMP_LIMITS', 'sometimes');
    vi.resetModules();
    const config = await import('@/config/server-config.js');
    expect(() => config.getServerConfig()).toThrow(/LOC_CLAMP_LIMITS/);
  });

  it('resolves requestDelayMs to 0 from the vitest env override, so mocked suites never pace', () => {
    expect(getServerConfig().requestDelayMs).toBe(0);
  });
});
