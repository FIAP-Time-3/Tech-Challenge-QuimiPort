import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import {
  CreateOrUpdateProdutoQuimicoDto,
  ListProdutoQuimicoQueryDto,
} from '../infrastructure/dtos/produto-quimico.request.dtos.js';
import { ProdutoQuimicoResponseDto } from '../infrastructure/dtos/produto-quimico.response.dtos.js';
import { Prisma } from '../../../infra/database/generated/prisma/client.js';
import { PaginatedResponseDto } from '../../../infra/paginated-sort/pagination/paginated.response.dtos.js';
import {
  adjustPaginationAndSortOptions,
  buildSearchFilter,
} from '../../../infra/paginated-sort/paginated-sort.utils.js';

@Injectable()
export class ProdutoQuimicoService {
  private readonly logger = new Logger(ProdutoQuimicoService.name);
  public readonly fields = Prisma.ProdutosQuimicosScalarFieldEnum;

  constructor(private readonly prisma: PrismaService) {}

  async create({
    body,
  }: {
    body: CreateOrUpdateProdutoQuimicoDto;
  }): Promise<ProdutoQuimicoResponseDto> {
    await this.checkDuplicated({ body });
    const newProduct = await this.prisma.produtosQuimicos.create({
      data: body,
    });
    this.logger.log(`Produto químico ${newProduct.id} cadastrado`);

    return await this.findOne({ id: newProduct.id });
  }

  async findAll({
    paginatedSort,
  }: {
    paginatedSort: ListProdutoQuimicoQueryDto;
  }): Promise<PaginatedResponseDto<ProdutoQuimicoResponseDto>> {
    const searchFilter = buildSearchFilter(paginatedSort.search, [
      'nome',
      'numeroONU',
      'descricao',
    ]);
    const where: Prisma.ProdutosQuimicosWhereInput | undefined =
      searchFilter || paginatedSort.status !== undefined
        ? {
            ...searchFilter,
            ...(paginatedSort.status !== undefined
              ? { status: paginatedSort.status }
              : {}),
          }
        : undefined;
    const [products, total] = await Promise.all([
      this.prisma.produtosQuimicos.findMany({
        ...(where ? { where } : {}),
        ...adjustPaginationAndSortOptions({
          paginatedSort,
          fields: this.fields,
        }),
      }),
      where
        ? this.prisma.produtosQuimicos.count({ where })
        : this.prisma.produtosQuimicos.count(),
    ]);
    return new PaginatedResponseDto(
      plainToInstance(ProdutoQuimicoResponseDto, products),
      paginatedSort.page,
      paginatedSort.limit,
      total,
    );
  }

  async findOne({ id }: { id: number }): Promise<ProdutoQuimicoResponseDto> {
    const product = await this.prisma.produtosQuimicos.findUnique({
      where: { id },
    });
    if (!product) {
      throw new NotFoundException('Produto quimico não encontrado');
    }

    return plainToInstance(ProdutoQuimicoResponseDto, product);
  }

  async update({
    id,
    body,
  }: {
    id: number;
    body: CreateOrUpdateProdutoQuimicoDto;
  }): Promise<ProdutoQuimicoResponseDto> {
    await this.checkDuplicated({ body, id });
    const product = await this.prisma.produtosQuimicos.findUnique({
      where: { id },
    });
    if (!product) {
      throw new NotFoundException('Produto quimico não encontrado');
    }

    await this.prisma.produtosQuimicos.update({
      where: { id },
      data: body,
    });
    return await this.findOne({ id });
  }

  async inativar({ id }: { id: number }): Promise<ProdutoQuimicoResponseDto> {
    const product = await this.prisma.produtosQuimicos.findUnique({
      where: { id },
    });
    if (!product) {
      throw new NotFoundException('Produto quimico não encontrado');
    }

    if (product.status) {
      await this.prisma.produtosQuimicos.update({
        where: { id },
        data: { status: false },
      });
      this.logger.log(`Produto químico ${id} inativado`);
    }

    return await this.findOne({ id });
  }

  async remove({ id }: { id: number }): Promise<{ id: number }> {
    await this.findOne({ id });

    const cargasAssociadas = await this.prisma.cargaQuimicas.count({
      where: {
        produtoQuimicoId: id,
      },
    });

    if (cargasAssociadas > 0) {
      throw new ConflictException(
        'O produto químico não pode ser excluído pois está associado a uma ou mais cargas.',
      );
    }

    return this.prisma.produtosQuimicos.delete({
      where: { id },
    });
  }

  private async checkDuplicated({
    id,
    body,
  }: {
    id?: number;
    body: CreateOrUpdateProdutoQuimicoDto;
  }) {
    const duplicated = await this.prisma.produtosQuimicos.count({
      where: {
        nome: { equals: body.nome, mode: 'insensitive' },
        NOT: { id: id ?? undefined },
      },
    });
    if (duplicated > 0) {
      throw new ConflictException('Produto Quimico Duplicado');
    }
  }
}
