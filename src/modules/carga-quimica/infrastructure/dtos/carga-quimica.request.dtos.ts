import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { StatusCargaEnum } from '../../domain/value-objects/status-carga.enum.js';
import { TipoDocumentoEnum } from '../../domain/value-objects/tipo-documento.enum.js';
import { PaginatedSortQueryDto } from '../../../../infra/paginated-sort/paginated-sort.query.dtos.js';
import { UnidadeMedidaEnum } from '../../domain/value-objects/unidade-medida.enum.js';

export class CreateOrUpdateCargaQuimicaDto {
  @ApiProperty({ example: 1, type: 'integer', minimum: 1 })
  @IsInt()
  @IsPositive()
  produtoQuimicoId: number;

  @ApiProperty({
    example: 12.5,
    type: 'number',
    minimum: 0.001,
    description: 'Deve ser maior que zero, com até 3 casas decimais',
  })
  @IsNumber(
    {
      allowNaN: false,
      allowInfinity: false,
      maxDecimalPlaces: 3,
    },
    {
      message:
        'quantidade deve ser um número válido com até 3 casas decimais',
    },
  )
  @IsPositive({ message: 'quantidade deve ser maior que zero' })
  quantidade: number;

  @ApiProperty({
    enum: UnidadeMedidaEnum,
    example: UnidadeMedidaEnum.QUILOGRAMA,
  })
  @IsEnum(UnidadeMedidaEnum)
  unidadeMedida: UnidadeMedidaEnum;

  @ApiProperty({ example: 'Porto de Rotterdam' })
  @IsString()
  @IsNotEmpty()
  origem: string;

  @ApiProperty({ example: 'Terminal 3 - Santos' })
  @IsString()
  @IsNotEmpty()
  destino: string;

  @ApiProperty({
    example: 3,
    type: 'integer',
    minimum: 1,
    description: 'ID de um usuário ativo com perfil OPERADOR. Obrigatório.',
  })
  @IsInt()
  @IsPositive()
  responsavelTecnicoId: number;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    example: '2026-11-01T10:00:00.000Z',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dataEntrada?: Date;
}

export class UpdateStatusDto {
  @ApiProperty({ enum: StatusCargaEnum })
  @IsEnum(StatusCargaEnum)
  statusCarga: StatusCargaEnum;

  @ApiPropertyOptional({ example: 'Obrigatório ao bloquear ou cancelar' })
  @IsOptional()
  @IsString()
  motivo?: string;
}

export class MotivoDto {
  @ApiProperty({ example: 'Inconsistência na documentação' })
  @IsString()
  @IsNotEmpty()
  motivo: string;
}

export class CreateDocumentoDto {
  @ApiProperty({ enum: TipoDocumentoEnum })
  @IsEnum(TipoDocumentoEnum)
  tipoDocumento: TipoDocumentoEnum;
}

export class ListCargaQuimicaQueryDto extends PaginatedSortQueryDto {
  @ApiPropertyOptional({
    enum: StatusCargaEnum,
    isArray: true,
    description: 'Filtro por um ou mais status da carga.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (Array.isArray(value)) {
      const items = value.flatMap((item: unknown) =>
        typeof item === 'string'
          ? item
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [item],
      );
      return items.length > 0 ? items : undefined;
    }
    if (typeof value === 'string') {
      const items = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return items.length > 0 ? items : undefined;
    }
    return value;
  })
  @IsArray()
  @IsEnum(StatusCargaEnum, { each: true })
  status?: StatusCargaEnum[];
}
