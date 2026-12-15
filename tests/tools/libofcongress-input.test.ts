/**
 * @fileoverview Canonical tool schemas and arguments at the framework validation boundary.
 * @module tests/tools/libofcongress-input.test
 */
import { z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { locBrowseCollections } from '@/mcp-server/tools/definitions/libofcongress-browse-collections.tool.js';
import { locGetItem } from '@/mcp-server/tools/definitions/libofcongress-get-item.tool.js';
import { locGetNewspaperPage } from '@/mcp-server/tools/definitions/libofcongress-get-newspaper-page.tool.js';
import { locSearchItems } from '@/mcp-server/tools/definitions/libofcongress-search-items.tool.js';
import { locSearchNewspapers } from '@/mcp-server/tools/definitions/libofcongress-search-newspapers.tool.js';
import { locSearchSubjects } from '@/mcp-server/tools/definitions/libofcongress-search-subjects.tool.js';
import { contentText, structured, wireError } from '../helpers/tool-result.js';

const searches = [locSearchItems, locSearchNewspapers, locSearchSubjects, locBrowseCollections];
const pageUrl = 'https://chroniclingamerica.loc.gov/lccn/sn83030214/1898-01-02/ed-1/seq-1/';

// Raw wire arguments can use keys outside the canonical TypeScript input type.
const call = runToolContract<Parameters<typeof runToolContract>[0]>;

for (const definition of [...searches, locGetItem, locGetNewspaperPage]) {
  describe(definition.name, () => {
    const canonical =
      definition === locGetItem
        ? { item_id: '28029803' }
        : definition === locGetNewspaperPage
          ? { page_url: pageUrl }
          : { query: 'music' };

    it('advertises only canonical required keys and rejects unknown arguments', async () => {
      const schema = z.toJSONSchema(definition.input, { io: 'input' });
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required ?? []).toEqual(
        definition === locBrowseCollections ? [] : Object.keys(canonical),
      );
      const result = await call(definition, { ...canonical, unrelated: 'unknown' });
      expect(wireError(result)).toMatchObject({
        code: -32602,
        data: { reason: 'invalid_arguments' },
      });
      expect(contentText(result)).toContain('unrelated');
    });

    if (definition === locGetNewspaperPage) return;
    const key = definition === locGetItem ? 'page_limit' : 'limit';
    it('keeps the default window when the count is omitted', () => {
      expect(definition.input.parse(canonical)).toMatchObject({
        [key]: definition === locGetItem ? 50 : definition === locSearchSubjects ? 10 : 25,
      });
    });
    it('allows requests through the safe integer limit', () => {
      const schema = z.toJSONSchema(definition.input, { io: 'input' });
      expect(schema.properties?.[key]).toMatchObject({ maximum: Number.MAX_SAFE_INTEGER });
      expect(
        definition.input.parse({ ...canonical, [key]: Number.MAX_SAFE_INTEGER }),
      ).toMatchObject({
        [key]: Number.MAX_SAFE_INTEGER,
      });
    });
    it('accepts only positive safe integer counts', () => {
      for (const count of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        expect(definition.input.safeParse({ ...canonical, [key]: count }).success).toBe(false);
      }
      expect(definition.input.parse({ ...canonical, [key]: 1 })).toMatchObject({ [key]: 1 });
    });
  });
}

const aliases = [
  ...searches.flatMap((definition) =>
    ['q', 'keyword', 'keywords'].map((alias) => ({
      definition,
      alias,
      target: 'query',
      value: 'music',
    })),
  ),
  { definition: locGetItem, alias: 'id', target: 'item_id', value: '28029803' },
  { definition: locGetNewspaperPage, alias: 'url', target: 'page_url', value: pageUrl },
  ...['date1', 'start_date'].map((alias) => ({
    definition: locSearchNewspapers,
    alias,
    target: 'date_start',
    value: 1912,
  })),
  ...['date2', 'end_date'].map((alias) => ({
    definition: locSearchNewspapers,
    alias,
    target: 'date_end',
    value: '1912-04-30',
  })),
];

it.each(aliases)(
  '$definition.name maps $alias to $target without advertising it',
  async ({ definition, alias, target, value }) => {
    const schema = z.toJSONSchema(definition.input, { io: 'input' });
    expect(schema.properties).not.toHaveProperty(alias);
    expect(schema.properties).toHaveProperty(target);
    const args = { ...(target.startsWith('date_') && { query: 'music' }), [alias]: value };
    // Return what the handler receives after core's rewrite and the tool's own schema parse.
    const result = await call(
      {
        name: definition.name,
        description: definition.description,
        input: definition.input,
        inputAliases: definition.inputAliases ?? {},
        handler: (input) => ({ parsed: input }),
        output: z.object({ parsed: z.record(z.string(), z.unknown()) }),
      },
      args,
    );
    expect(structured(result).parsed).toMatchObject({ [target]: value });
    expect(structured(result).parsed).not.toHaveProperty(alias);
    expect(contentText(result)).toContain(String(value));
    const conflict = await call(definition, { ...args, [target]: value });
    const hint = `${alias} is an alias of ${target}`;
    expect(wireError(conflict)).toMatchObject({
      code: -32602,
      data: { recovery: { hint: expect.stringContaining(hint) } },
    });
    expect(contentText(conflict)).toContain(hint);
  },
);

it.each([
  { q: 'music', keyword: 'music' },
  { keyword: 'jazz', q: 'music' },
  { query: 'jazz', date1: 1912, start_date: 1912 },
  { query: 'jazz', end_date: 1912, date2: 1913 },
])('rejects two aliases for one target in %o', async (args) => {
  const result = await call(locSearchNewspapers, args);
  const error = wireError(result);
  expect(error.code).toBe(-32602);
  const hint = error.data?.recovery?.hint;
  expect(hint).toContain('are aliases of');
  expect(hint).toContain('send one of them, not both');
  expect(contentText(result)).toContain(hint);
});

it('reports the date rewrite when validation fails', async () => {
  const result = await call(locSearchNewspapers, { query: 'jazz', date1: '1912x' });
  const hint = 'Validated date1 as date_start.';
  expect(wireError(result)).toMatchObject({
    code: -32602,
    data: {
      input: { aliased: [{ alias: 'date1', target: 'date_start' }] },
      recovery: { hint: expect.stringContaining(hint) },
    },
  });
  expect(contentText(result)).toContain(hint);
});

it('checks the calendar after resolving date aliases', async () => {
  const result = await call(locSearchNewspapers, { query: 'jazz', date1: '1912-02-30' });
  expect(wireError(result)).toMatchObject({
    code: -32007,
    data: { field: 'date_start', reason: 'invalid_date' },
  });
  expect(contentText(result)).toContain('date_start');
  expect(contentText(result)).toContain('invalid_date');
});
