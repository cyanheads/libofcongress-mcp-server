/**
 * @fileoverview Domain types for the LC Linked Data service (id.loc.gov).
 * @module services/lc-linked-data/types
 */

/** Normalized LCSH subject heading record */
export type LcSubjectHeading = {
  label: string;
  uri: string;
};

/** Exact authorized-label or variant-label hit from the top left-anchored `suggest2` results. */
export type LcExactSubjectMatch = LcSubjectHeading & {
  /** Exact variant or former heading (`vLabel`) that matched when `label` itself did not. */
  matched_variant?: string;
};
