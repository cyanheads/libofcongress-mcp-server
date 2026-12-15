/**
 * @fileoverview Small LOC volumes with one file group per page and a separate OCR index.
 * @module tests/fixtures/book-text
 */

/** A paged LOC resource whose derivative can be supplied independently of the item. */
export function volume(name: string, pages: number) {
  return {
    url: `https://www.loc.gov/resource/${name}/`,
    fulltext_derivative: `https://tile.loc.gov/storage-services/public/gdc/${name}/${name}.text.json`,
    files: Array.from({ length: pages }, () => [{ mimetype: 'text/plain' }]),
  };
}
