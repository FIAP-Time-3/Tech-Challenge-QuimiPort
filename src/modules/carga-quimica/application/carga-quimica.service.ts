import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { RolesEnum } from '../../../infra/security/enums/roles.enum.js';
import { gerarCodigoCarga } from '../domain/carga-quimica.codigo.js';
import { documentosFaltantes } from '../domain/carga-quimica.documentos.js';
import {
  ehTerminal,
  podeTransicionar,
  STATUS_QUE_EXIGEM_MOTIVO,
} from '../domain/carga-quimica.transicoes.js';
import { StatusCargaEnum } from '../domain/value-objects/status-carga.enum.js';
import { TipoDocumentoEnum } from '../domain/value-objects/tipo-documento.enum.js';
import {
  CreateOrUpdateCargaQuimicaDto,
  ListCargaQuimicaQueryDto,
} from '../infrastructure/dtos/carga-quimica.request.dtos.js';
import {
  CargaQuimicaResponseDto,
  DocumentoResponseDto,
  MovimentacaoResponseDto,
} from '../infrastructure/dtos/carga-quimica.response.dtos.js';
import {
  perfilPodeAgir,
  perfilPodeCancelar,
  type UsuarioLogado,
} from './carga-quimica.permissoes.js';
import { PaginatedSortQueryDto } from '../../../infra/paginated-sort/paginated-sort.query.dtos.js';
import {
  adjustPaginationAndSortOptions,
  buildSearchFilter,
} from '../../../infra/paginated-sort/paginated-sort.utils.js';
import { Prisma } from '../../../infra/database/generated/prisma/client.js';
import { PaginatedResponseDto } from '../../../infra/paginated-sort/pagination/paginated.response.dtos.js';

const INCLUDE_CARGA = {
  produtoQuimico: true,
  documentoCargases: {
    select: { id: true, tipoDocumento: true, validado: true, createdAt: true },
  },
  responsavelTecnico: { select: { id: true, name: true, email: true } },
} as const;

function caminhoDocumento(idCarga: number, docId: number): string {
  return join(
    process.cwd(),
    'public',
    'docs',
    String(idCarga),
    `documento-${docId}.pdf`,
  );
}

function isFileNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

@Injectable()
export class CargaQuimicaService {
  public readonly fields = Prisma.CargaQuimicasScalarFieldEnum;

  private readonly logger = new Logger(CargaQuimicaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create({
    body,
    usuario,
  }: {
    body: CreateOrUpdateCargaQuimicaDto;
    usuario: UsuarioLogado;
  }): Promise<CargaQuimicaResponseDto> {
    const produto = await this.getProdutoAtivo(body.produtoQuimicoId);
    await this.getTecnicoAtivo(body.responsavelTecnicoId);

    const carga = await this.prisma.$transaction(async (tx) => {
      const created = await tx.cargaQuimicas.create({
        data: {
          produtoQuimicoId: produto.id,
          quantidade: body.quantidade,
          unidadeMedida: body.unidadeMedida,
          origem: body.origem,
          destino: body.destino,
          responsavelTecnicoId: body.responsavelTecnicoId,
          dataEntrada: body.dataEntrada,
          statusCarga: StatusCargaEnum.CADASTRADA,
          classeRiscoONU: produto.classeRisco,
        },
      });

      await tx.movimentacoes.create({
        data: {
          cargaQuimicaId: created.id,
          step: 1,
          statusAnterior: null,
          statusAtual: StatusCargaEnum.CADASTRADA,
          notes: 'Carga cadastrada',
          usuarioId: usuario.id,
        },
      });

      return created;
    });

    this.logger.log(
      `Carga ${gerarCodigoCarga(carga.id)} registrada (produto ${produto.id}, usuário ${usuario.id})`,
    );
    return await this.findOne({ id: carga.id });
  }

  async findAll({
    paginatedSort,
  }: {
    paginatedSort: ListCargaQuimicaQueryDto;
  }): Promise<PaginatedResponseDto<CargaQuimicaResponseDto>> {
    const searchFilter = buildSearchFilter(paginatedSort.search, [
      'origem',
      'destino',
      'unidadeMedida',
      'statusCarga',
      'produtoQuimico.nome',
      'produtoQuimico.numeroONU',
      'responsavelTecnico.name',
    ]);
    const hasStatus = Boolean(paginatedSort.status?.length);
    const where: Prisma.CargaQuimicasWhereInput | undefined =
      searchFilter || hasStatus
        ? {
            ...searchFilter,
            ...(hasStatus ? { statusCarga: { in: paginatedSort.status } } : {}),
          }
        : undefined;

    const [cargas, total] = await Promise.all([
      this.prisma.cargaQuimicas.findMany({
        ...(where ? { where } : {}),
        include: INCLUDE_CARGA,
        ...adjustPaginationAndSortOptions({
          paginatedSort,
          fields: this.fields,
        }),
      }),
      where
        ? this.prisma.cargaQuimicas.count({ where })
        : this.prisma.cargaQuimicas.count(),
    ]);
    return new PaginatedResponseDto(
      cargas.map((carga) => this.toResponse(carga)),
      paginatedSort.page,
      paginatedSort.limit,
      total,
    );
  }

  async findOne({ id }: { id: number }): Promise<CargaQuimicaResponseDto> {
    const carga = await this.prisma.cargaQuimicas.findUnique({
      where: { id },
      include: INCLUDE_CARGA,
    });
    if (!carga) {
      throw new NotFoundException('Carga química não encontrada');
    }
    return this.toResponse(carga);
  }

  async historico({
    id,
    paginatedSort,
  }: {
    id: number;
    paginatedSort: PaginatedSortQueryDto;
  }): Promise<PaginatedResponseDto<MovimentacaoResponseDto>> {
    await this.getCarga(id);
    const where: Prisma.MovimentacoesWhereInput = {
      cargaQuimicaId: id,
      ...buildSearchFilter(paginatedSort.search, [
        'statusAnterior',
        'statusAtual',
        'notes',
      ]),
    };

    const [movimentacoes, total] = await Promise.all([
      this.prisma.movimentacoes.findMany({
        where,
        ...adjustPaginationAndSortOptions({
          paginatedSort,
          fields: this.fields,
        }),
        orderBy: { step: 'asc' },
      }),
      this.prisma.movimentacoes.count({
        where,
      }),
    ]);

    return new PaginatedResponseDto(
      plainToInstance(MovimentacaoResponseDto, movimentacoes, {
        excludeExtraneousValues: true,
      }),
      paginatedSort.page,
      paginatedSort.limit,
      total,
    );
  }

  async update({
    id,
    body,
  }: {
    id: number;
    body: CreateOrUpdateCargaQuimicaDto;
  }): Promise<CargaQuimicaResponseDto> {
    const carga = await this.getCarga(id);

    const status = carga.statusCarga as StatusCargaEnum;
    if (ehTerminal(status)) {
      throw new ConflictException(
        `Carga ${status} não pode mais ser alterada.`,
      );
    }

    let classeRiscoONU = carga.classeRiscoONU;
    if (body.produtoQuimicoId !== carga.produtoQuimicoId) {
      if (status !== StatusCargaEnum.CADASTRADA) {
        throw new ConflictException(
          'O produto só pode ser alterado enquanto a carga está CADASTRADA.',
        );
      }
      const produto = await this.getProdutoAtivo(body.produtoQuimicoId);
      classeRiscoONU = produto.classeRisco;
    }

    if (body.responsavelTecnicoId !== carga.responsavelTecnicoId) {
      await this.getTecnicoAtivo(body.responsavelTecnicoId);
    }

    await this.prisma.cargaQuimicas.update({
      where: { id },
      data: {
        produtoQuimicoId: body.produtoQuimicoId,
        quantidade: body.quantidade,
        unidadeMedida: body.unidadeMedida,
        origem: body.origem,
        destino: body.destino,
        responsavelTecnicoId: body.responsavelTecnicoId,
        dataEntrada: body.dataEntrada,
        classeRiscoONU,
      },
    });

    return await this.findOne({ id });
  }

  // Única porta de entrada para mudar o status da carga.
  async transicionar({
    id,
    statusDestino,
    motivo,
    usuario,
  }: {
    id: number;
    statusDestino: StatusCargaEnum;
    motivo?: string;
    usuario: UsuarioLogado;
  }): Promise<CargaQuimicaResponseDto> {
    const carga = await this.prisma.cargaQuimicas.findUnique({
      where: { id },
      include: { documentoCargases: true },
    });
    if (!carga) {
      throw new NotFoundException('Carga química não encontrada');
    }
    const statusAtual = carga.statusCarga as StatusCargaEnum;

    const autorizado =
      statusDestino === StatusCargaEnum.CANCELADA
        ? perfilPodeCancelar(usuario.role)
        : perfilPodeAgir(usuario.role, statusAtual);
    if (!autorizado) {
      throw new ForbiddenException(
        'Seu perfil não pode executar esta ação na etapa atual da carga.',
      );
    }

    if (!podeTransicionar(statusAtual, statusDestino)) {
      this.logger.warn(
        `Transição recusada na carga ${gerarCodigoCarga(id)}: ${statusAtual} -> ${statusDestino}`,
      );
      throw new ConflictException(
        `Transição inválida: ${statusAtual} -> ${statusDestino}.`,
      );
    }

    const motivoLimpo = motivo?.trim();
    if (STATUS_QUE_EXIGEM_MOTIVO.includes(statusDestino) && !motivoLimpo) {
      throw new BadRequestException(
        'O motivo é obrigatório para bloquear ou cancelar a carga.',
      );
    }

    if (statusDestino === StatusCargaEnum.LIBERADA) {
      const faltantes = documentosFaltantes(carga.documentoCargases);
      if (faltantes.length > 0) {
        throw new ConflictException(
          `Documentação obrigatória pendente: ${faltantes.join(', ')}.`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const ultimo = await tx.movimentacoes.aggregate({
        where: { cargaQuimicaId: id },
        _max: { step: true },
      });

      await tx.cargaQuimicas.update({
        where: { id },
        data: { statusCarga: statusDestino },
      });

      await tx.movimentacoes.create({
        data: {
          cargaQuimicaId: id,
          step: (ultimo._max.step ?? 0) + 1,
          statusAnterior: statusAtual,
          statusAtual: statusDestino,
          notes: motivoLimpo ?? null,
          usuarioId: usuario.id,
        },
      });
    });

    this.logger.log(
      `Carga ${gerarCodigoCarga(id)}: ${statusAtual} -> ${statusDestino} (usuário ${usuario.id})`,
    );
    return await this.findOne({ id });
  }

  async bloquear(args: { id: number; motivo: string; usuario: UsuarioLogado }) {
    return await this.transicionar({
      ...args,
      statusDestino: StatusCargaEnum.BLOQUEADA,
    });
  }

  async liberar(args: { id: number; usuario: UsuarioLogado }) {
    return await this.transicionar({
      ...args,
      statusDestino: StatusCargaEnum.LIBERADA,
    });
  }

  async cancelar(args: { id: number; motivo: string; usuario: UsuarioLogado }) {
    return await this.transicionar({
      ...args,
      statusDestino: StatusCargaEnum.CANCELADA,
    });
  }

  async adicionarDocumento({
    id,
    tipoDocumento,
    arquivo,
  }: {
    id: number;
    tipoDocumento: TipoDocumentoEnum;
    arquivo: Buffer;
  }): Promise<DocumentoResponseDto> {
    const carga = await this.getCarga(id);
    if (ehTerminal(carga.statusCarga as StatusCargaEnum)) {
      throw new ConflictException(
        'Carga finalizada ou cancelada não aceita novos documentos.',
      );
    }

    const existente = await this.prisma.documentoCargas.findFirst({
      where: { cargaQuimicaId: id, tipoDocumento },
    });
    if (existente) {
      throw new ConflictException(
        `O documento ${tipoDocumento} já está registrado nesta carga.`,
      );
    }

    const documento = await this.prisma.documentoCargas.create({
      data: {
        cargaQuimicaId: id,
        tipoDocumento,
        validado: false,
      },
    });
    const diretorio = join(process.cwd(), 'public', 'docs', String(id));
    try {
      await mkdir(diretorio, { recursive: true });
      await writeFile(caminhoDocumento(id, documento.id), arquivo);
    } catch (error) {
      try {
        await this.prisma.documentoCargas.delete({
          where: { id: documento.id },
        });
      } catch (cleanupError) {
        this.logger.error(
          `Não foi possível remover o registro do documento ${documento.id} após falha ao salvar o arquivo.`,
          cleanupError instanceof Error
            ? cleanupError.stack
            : String(cleanupError),
        );
      }
      throw error;
    }

    this.logger.log(
      `Documento ${tipoDocumento} registrado na carga ${gerarCodigoCarga(id)}`,
    );
    return plainToInstance(DocumentoResponseDto, documento, {
      excludeExtraneousValues: true,
    });
  }

  async obterArquivoDocumento({
    id,
    docId,
  }: {
    id: number;
    docId: number;
  }): Promise<Buffer> {
    const documento = await this.prisma.documentoCargas.findFirst({
      where: { id: docId, cargaQuimicaId: id },
      select: { id: true },
    });
    if (!documento) {
      throw new NotFoundException(
        'Arquivo do documento não encontrado nesta carga',
      );
    }

    try {
      return await readFile(caminhoDocumento(id, docId));
    } catch (error) {
      if (isFileNotFound(error)) {
        throw new NotFoundException(
          'Arquivo do documento não encontrado nesta carga',
        );
      }
      throw error;
    }
  }

  async validarDocumento({
    id,
    docId,
  }: {
    id: number;
    docId: number;
  }): Promise<DocumentoResponseDto> {
    await this.getCarga(id);
    const documento = await this.prisma.documentoCargas.findFirst({
      where: { id: docId, cargaQuimicaId: id },
    });
    if (!documento) {
      throw new NotFoundException('Documento não encontrado nesta carga');
    }

    const atualizado = await this.prisma.documentoCargas.update({
      where: { id: docId },
      data: { validado: true },
    });
    this.logger.log(
      `Documento ${atualizado.tipoDocumento} validado na carga ${gerarCodigoCarga(id)}`,
    );
    return plainToInstance(DocumentoResponseDto, atualizado, {
      excludeExtraneousValues: true,
    });
  }

  private toResponse(carga: {
    id: number;
    documentoCargases: unknown;
  }): CargaQuimicaResponseDto {
    return plainToInstance(
      CargaQuimicaResponseDto,
      {
        ...carga,
        codigo: gerarCodigoCarga(carga.id),
        documentos: carga.documentoCargases,
      },
      { excludeExtraneousValues: true },
    );
  }

  private async getCarga(id: number) {
    const carga = await this.prisma.cargaQuimicas.findUnique({ where: { id } });
    if (!carga) {
      throw new NotFoundException('Carga química não encontrada');
    }
    return carga;
  }

  private async getProdutoAtivo(produtoQuimicoId: number) {
    const produto = await this.prisma.produtosQuimicos.findUnique({
      where: { id: produtoQuimicoId },
    });
    if (!produto) {
      throw new BadRequestException('Produto químico não encontrado');
    }
    if (!produto.status) {
      throw new BadRequestException(
        'Produto químico inativo não pode ser usado em cargas.',
      );
    }
    return produto;
  }

  private async getTecnicoAtivo(usuarioId: number) {
    const usuario = await this.prisma.user.findUnique({
      where: {
        id: usuarioId,
        role: { in: [RolesEnum.ADMINISTRADOR, RolesEnum.OPERADOR] },
      },
    });
    if (!usuario) {
      throw new BadRequestException('Responsável técnico não encontrado');
    }
    if (!usuario.status) {
      throw new BadRequestException(
        'Responsável técnico inativo não pode ser designado.',
      );
    }
    if (
      ![RolesEnum.OPERADOR, RolesEnum.ADMINISTRADOR].includes(
        usuario.role as RolesEnum,
      )
    ) {
      throw new BadRequestException(
        'O usuário informado não possui o perfil adequado (ADMINISTRADOR ou OPERADOR).',
      );
    }
    return usuario;
  }
}
