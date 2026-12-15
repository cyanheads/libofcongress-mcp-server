/**
 * @fileoverview Apply the configured page-size policy once per tool call, before retries.
 * @module services/page-limit
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, validationError } from '@cyanheads/mcp-ts-core/errors';
import { ATTR_MCP_TOOL_NAME, createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';

const clamps = createCounter(
  'loc.limit.clamps',
  'Page sizes reduced to the per-call cap',
  '{clamp}',
);

/** Shared by all tools whose operating caps can be made strict. */
export const limitExceeded = {
  reason: 'limit_exceeded',
  code: JsonRpcErrorCode.ValidationError,
  retryable: false,
  thrownBy: 'service',
  when: 'The requested count exceeds the per-call cap and this server rejects larger requests.',
  recovery: 'Use the stated cap or a smaller positive integer, or omit the count for the default.',
} as const;

/** Reject oversize requests in strict mode, otherwise log and count the reduction. */
export function pageLimitFor(ctx: Context, tool: string, requested: number, cap: number): number {
  if (requested <= cap) return requested;
  const field = tool === 'libofcongress_get_item' ? 'page_limit' : 'limit';
  if (!getServerConfig().clampLimits) {
    throw validationError(`Requested ${field} ${requested} exceeds the per-call cap of ${cap}.`, {
      reason: limitExceeded.reason,
      field,
      requested,
      cap,
    });
  }
  ctx.log.notice('LOC limit clamped', { tool, field, requested, cap });
  clamps.add(1, { [ATTR_MCP_TOOL_NAME]: tool });
  return cap;
}
