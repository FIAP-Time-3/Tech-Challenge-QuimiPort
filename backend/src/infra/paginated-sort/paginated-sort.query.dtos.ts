import { ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { PaginatedQueryDto } from './pagination/pagination.query.dtos.js';
import { SortQueryDto } from './sort/sort.query.dtos.js';
import { IsOptional, IsString } from 'class-validator';

export class PaginatedSortQueryDto extends IntersectionType(
  PaginatedQueryDto,
  SortQueryDto,
) {
  @ApiPropertyOptional({
    description: 'Termo de busca parcial aplicado nos campos pesquisáveis.',
  })
  @IsOptional()
  @IsString()
  search?: string;
}
