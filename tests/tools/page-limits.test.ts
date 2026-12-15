/**
 * @fileoverview Per-call limits on the wire, before any upstream request or retry.
 * @module tests/tools/page-limits.test
 */

import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as serverConfig from '@/config/server-config.js';
import { locBrowseCollections } from '@/mcp-server/tools/definitions/libofcongress-browse-collections.tool.js';
import { locGetItem } from '@/mcp-server/tools/definitions/libofcongress-get-item.tool.js';
import { locSearchItems } from '@/mcp-server/tools/definitions/libofcongress-search-items.tool.js';
import { locSearchNewspapers } from '@/mcp-server/tools/definitions/libofcongress-search-newspapers.tool.js';
import { locSearchSubjects } from '@/mcp-server/tools/definitions/libofcongress-search-subjects.tool.js';
import { initLcLinkedDataService } from '@/services/lc-linked-data/lc-linked-data-service.js';
import { initLocApiService } from '@/services/loc-api/loc-api-service.js';
import { contentText, structured, wireError } from '../helpers/tool-result.js';

const count = vi.hoisted(() => vi.fn());
vi.mock(import('@cyanheads/mcp-ts-core/utils'), async (original) => ({
  ...(await original()),
  createCounter: (name: string) => ({ add: (n, attrs) => count(name, n, attrs) }),
}));

const catalog = { results: [], pagination: { of: 0 } };
const cases = [
  [locGetItem, 1000, { item: { title: 'Railroad' }, resources: [] }],
  [locSearchItems, 250, catalog],
  [locSearchNewspapers, 250, catalog],
  [locBrowseCollections, 1000, catalog],
  [locSearchSubjects, 250, { hits: [], count: 0, start: 1, pagesize: 0 }],
] as const;

for (const [tool, cap, body] of cases) {
  describe(tool.name, () => {
    const field = tool === locGetItem ? 'page_limit' : 'limit';
    const effective = tool === locGetItem ? 'effectivePageLimit' : 'effectiveLimit';
    const fetchSpy = vi.fn(async () => Response.json(body));
    const notice = vi.fn();
    const definition: Parameters<typeof runToolContract>[0] = tool;
    const run = (limit: number) =>
      runToolContract(
        {
          ...definition,
          handler(input, ctx) {
            vi.spyOn(ctx.log, 'notice').mockImplementation(notice);
            return definition.handler(input, ctx);
          },
        },
        { ...(tool === locGetItem ? { item_id: '05006368' } : { query: 'music' }), [field]: limit },
      );

    beforeEach(async () => {
      const storage = await createInMemoryStorage();
      initLocApiService(config, storage);
      initLcLinkedDataService(config, storage);
      vi.stubGlobal('fetch', fetchSpy);
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.clearAllMocks();
      vi.unstubAllGlobals();
    });

    it.each([true, false])('enforces the cap with clampLimits=%s', async (clampLimits) => {
      const settings = serverConfig.getServerConfig();
      vi.spyOn(serverConfig, 'getServerConfig').mockReturnValue({ ...settings, clampLimits });
      const result = await run(cap + 1);
      const text = contentText(result);
      if (!clampLimits) {
        expect(fetchSpy).not.toHaveBeenCalled();
        const error = wireError(result);
        expect(error).toMatchObject({
          code: -32007,
          data: { reason: 'limit_exceeded', field, cap, requested: cap + 1, retryable: false },
        });
        expect(text).toContain('limit_exceeded');
        expect(error.data?.recovery?.hint).toContain('smaller positive integer');
        expect(text).toContain(error.data?.recovery?.hint);
        expect(text).toContain(String(cap));
        expect(text).toContain(String(cap + 1));
        expect(count).not.toHaveBeenCalled();
        expect(notice).not.toHaveBeenCalled();
      } else {
        expect(structured(result)[effective]).toBe(cap);
        expect(text).toContain(effective);
        expect(count).toHaveBeenCalledExactlyOnceWith('loc.limit.clamps', 1, {
          'mcp.tool.name': tool.name,
        });
        expect(notice).toHaveBeenCalledExactlyOnceWith('LOC limit clamped', {
          tool: tool.name,
          field,
          cap,
          requested: cap + 1,
        });
      }
      count.mockClear();
      notice.mockClear();
      const exact = await run(cap);
      expect(exact.isError).not.toBe(true);
      expect(structured(exact)).not.toHaveProperty(effective);
      expect(contentText(exact)).not.toContain(effective);
      expect(count).not.toHaveBeenCalled();
      expect(notice).not.toHaveBeenCalled();
    });
  });
}
