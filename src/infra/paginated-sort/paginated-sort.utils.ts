import { PaginatedSortQueryDto } from './paginated-sort.query.dtos.js';
import { adjustPaginationOption } from './pagination/pagination.utils.js';
import { adjustSortOption } from './sort/sort.utils.js';

export function adjustPaginationAndSortOptions({
  paginatedSort,
  fields,
}: {
  paginatedSort: PaginatedSortQueryDto;
  fields: Record<string, string>;
}) {
  return {
    ...adjustPaginationOption({
      page: paginatedSort.page,
      limit: paginatedSort.limit,
    }),
    ...adjustSortOption({
      column: paginatedSort.column,
      order: paginatedSort.order,
      fields: fields,
    }),
  };
}

function buildNestedCondition(
  path: string,
  filter: { contains: string; mode: 'insensitive' },
): Record<string, unknown> {
  return path
    .split('.')
    .reduceRight<
      Record<string, unknown>
    >((acc, key) => ({ [key]: acc }), filter);
}

export function buildSearchFilter(search?: string, columns: string[] = []) {
  const term = search?.trim();
  if (!term || columns.length === 0) {
    return undefined;
  }

  return {
    OR: columns.map((column) =>
      buildNestedCondition(column, { contains: term, mode: 'insensitive' }),
    ),
  };
}
