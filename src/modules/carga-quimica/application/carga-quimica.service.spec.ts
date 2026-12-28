import { Test, TestingModule } from '@nestjs/testing';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { StorageService } from '../../../infra/storage/storage.service.js';
import { StatusCargaEnum as S } from '../domain/value-objects/status-carga.enum.js';
import { TipoDocumentoEnum } from '../domain/value-objects/tipo-documento.enum.js';
import { CargaQuimicaService } from './carga-quimica.service.js';
import { UnidadeMedidaEnum } from '../domain/value-objects/unidade-medida.enum.js';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

describe('CargaQuimicaService', () => {
  let service: CargaQuimicaService;

  const prismaMock = {
    produtosQuimicos: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    cargaQuimicas: {
      count: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    movimentacoes: {
      create: vi.fn(),
      aggregate: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    documentoCargas: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  const admin = { id: 1, role: 'ADMINISTRADOR' };
  const tecnico = { id: 3, status: true, role: 'OPERADOR' };
  const body = {
    produtoQuimicoId: 1,
    quantidade: 100,
    unidadeMedida: UnidadeMedidaEnum.QUILOGRAMA,
    origem: 'Rotterdam',
    destino: 'Santos',
    responsavelTecnicoId: 3,
  };
  const docsOk = [
    { tipoDocumento: 'FISPQ', validado: true },
    { tipoDocumento: 'NOTA_FISCAL', validado: true },
  ];

  const carga = (statusCarga: S, documentoCargases: unknown[] = []) => ({
    id: 10,
    codigo: 'CQ-000010',
    produtoQuimicoId: 1,
    responsavelTecnicoId: 3,
    statusCarga,
    classeRiscoONU: 3,
    documentoCargases,
  });

  const dadosDaUltimaMovimentacao = () =>
    prismaMock.movimentacoes.create.mock.calls[0][0].data;

  const storageMock = {
    isS3Enabled: vi.fn(),
    upload: vi.fn(),
    download: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    storageMock.isS3Enabled.mockReturnValue(false);
    prismaMock.$transaction.mockImplementation((cb: (tx: unknown) => unknown) =>
      cb(prismaMock),
    );
    prismaMock.movimentacoes.aggregate.mockResolvedValue({ _max: { step: 1 } });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CargaQuimicaService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: StorageService, useValue: storageMock },
      ],
    }).compile();

    service = module.get(CargaQuimicaService);
  });

  describe('registro', () => {
    it('cria carga CADASTRADA, herda a classe do produto e registra o step 1', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 1,
        status: true,
        classeRisco: 3,
      });
      prismaMock.user.findUnique.mockResolvedValue(tecnico);
      prismaMock.cargaQuimicas.create.mockResolvedValue({ id: 10 });
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue({
        ...carga(S.CADASTRADA),
        ...body,
      });

      const result = await service.create({ body, usuario: admin });

      expect(prismaMock.cargaQuimicas.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          statusCarga: 'CADASTRADA',
          classeRiscoONU: 3,
          responsavelTecnicoId: 3,
        }),
      });
      expect(dadosDaUltimaMovimentacao()).toMatchObject({
        cargaQuimicaId: 10,
        step: 1,
        statusAnterior: null,
        statusAtual: 'CADASTRADA',
        usuarioId: 1,
      });
      expect(result.codigo).toBe('CQ-000010');
    });

    it('recusa produto inativo', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 1,
        status: false,
        classeRisco: 3,
      });

      await expect(service.create({ body, usuario: admin })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.cargaQuimicas.create).not.toHaveBeenCalled();
    });

    it('recusa produto inexistente', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue(null);

      await expect(service.create({ body, usuario: admin })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('recusa responsável técnico inexistente', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 1,
        status: true,
        classeRisco: 3,
      });
      prismaMock.user.findUnique.mockResolvedValue(null);

      await expect(service.create({ body, usuario: admin })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.cargaQuimicas.create).not.toHaveBeenCalled();
    });

    it('recusa responsável técnico inativo', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 1,
        status: true,
        classeRisco: 3,
      });
      prismaMock.user.findUnique.mockResolvedValue({
        ...tecnico,
        status: false,
      });

      await expect(service.create({ body, usuario: admin })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.cargaQuimicas.create).not.toHaveBeenCalled();
    });

    it('recusa despachante mesmo quando a consulta devolve o usuário', async () => {
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 1,
        status: true,
        classeRisco: 3,
      });
      prismaMock.user.findUnique.mockResolvedValue({
        ...tecnico,
        role: 'DESPACHANTE',
      });

      await expect(service.create({ body, usuario: admin })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.cargaQuimicas.create).not.toHaveBeenCalled();
    });
  });

  describe('consultas', () => {
    it('lista cargas paginadas e ordenadas com documentos e código público', async () => {
      prismaMock.cargaQuimicas.count.mockResolvedValue(3);
      prismaMock.cargaQuimicas.findMany.mockResolvedValue([
        {
          ...carga(S.CADASTRADA),
          documentoCargases: [],
          produtoQuimico: {
            id: 1,
            nome: 'Acetona',
            numeroONU: '1090',
            classeRisco: 3,
            status: true,
          },
        },
      ]);

      const result = await service.findAll({
        paginatedSort: {
          page: 2,
          limit: 2,
          column: 'dataEntrada',
          order: 'desc',
        },
      });

      expect(prismaMock.cargaQuimicas.findMany).toHaveBeenCalledWith({
        include: {
          produtoQuimico: true,
          documentoCargases: {
            select: {
              id: true,
              tipoDocumento: true,
              validado: true,
              createdAt: true,
            },
          },
          responsavelTecnico: {
            select: { id: true, name: true, email: true },
          },
        },
        skip: 2,
        take: 2,
        orderBy: { dataEntrada: 'desc' },
      });
      expect(prismaMock.cargaQuimicas.count).toHaveBeenCalledExactlyOnceWith();
      expect(result).toMatchObject({
        data: [{ codigo: 'CQ-000010', produtoQuimico: { numeroONU: '1090' } }],
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('converte quantidade decimal do Prisma para number na listagem e no detalhe', async () => {
      const cargaDecimal = {
        ...carga(S.CADASTRADA),
        quantidade: { toString: () => '12.500' },
        documentoCargases: [],
        produtoQuimico: {
          id: 1,
          nome: 'Acetona',
          numeroONU: '1090',
          classeRisco: 3,
          status: true,
        },
      };
      prismaMock.cargaQuimicas.count.mockResolvedValue(1);
      prismaMock.cargaQuimicas.findMany.mockResolvedValue([cargaDecimal]);
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(cargaDecimal);

      const listResult = await service.findAll({
        paginatedSort: { page: 1, limit: 10, column: 'id', order: 'asc' },
      });
      const detailResult = await service.findOne({ id: 10 });

      expect(listResult.data[0]?.quantidade).toBe(12.5);
      expect(typeof listResult.data[0]?.quantidade).toBe('number');
      expect(detailResult.quantidade).toBe(12.5);
      expect(typeof detailResult.quantidade).toBe('number');
    });

    it('devolve 404 ao consultar carga inexistente', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(null);

      await expect(service.findOne({ id: 99 })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('pagina o histórico da carga em ordem crescente de step', async () => {
      const where = { cargaQuimicaId: 10 };
      const query = {
        id: 10,
        paginatedSort: { page: 2, limit: 2, column: 'id', order: 'asc' },
      };
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.movimentacoes.findMany.mockResolvedValue([
        { id: 13, step: 3, statusAtual: S.EM_PREPARACAO },
      ]);
      prismaMock.movimentacoes.count.mockResolvedValue(3);

      const result = await service.historico(query);

      expect(prismaMock.movimentacoes.findMany).toHaveBeenCalledExactlyOnceWith(
        {
          where,
          orderBy: { step: 'asc' },
          skip: 2,
          take: 2,
        },
      );
      expect(prismaMock.movimentacoes.count).toHaveBeenCalledExactlyOnceWith({
        where,
      });
      expect(result).toMatchObject({
        data: [{ id: 13, step: 3, statusAtual: S.EM_PREPARACAO }],
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('mantém o total do histórico quando a página solicitada está vazia', async () => {
      const query = {
        id: 10,
        paginatedSort: { page: 3, limit: 2, column: 'id', order: 'asc' },
      };
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.movimentacoes.findMany.mockResolvedValue([]);
      prismaMock.movimentacoes.count.mockResolvedValue(3);

      await expect(service.historico(query)).resolves.toMatchObject({
        data: [],
        page: 3,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('devolve 404 ao consultar o histórico de carga inexistente', async () => {
      const query = {
        id: 99,
        paginatedSort: { page: 1, limit: 10, column: 'id', order: 'asc' },
      };
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(null);

      await expect(service.historico(query)).rejects.toThrow(NotFoundException);
      expect(prismaMock.movimentacoes.findMany).not.toHaveBeenCalled();
      expect(prismaMock.movimentacoes.count).not.toHaveBeenCalled();
    });
  });

  describe('atualização de dados', () => {
    it('devolve 404 ao atualizar carga inexistente', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(null);

      await expect(service.update({ id: 99, body })).rejects.toThrow(
        NotFoundException,
      );
      expect(prismaMock.cargaQuimicas.update).not.toHaveBeenCalled();
    });

    it('recusa trocar o produto fora de CADASTRADA', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );

      await expect(
        service.update({ id: 10, body: { ...body, produtoQuimicoId: 2 } }),
      ).rejects.toThrow(ConflictException);
      expect(prismaMock.cargaQuimicas.update).not.toHaveBeenCalled();
    });

    it('troca o produto em CADASTRADA e atualiza a classe herdada', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.CADASTRADA),
      );
      prismaMock.produtosQuimicos.findUnique.mockResolvedValue({
        id: 2,
        status: true,
        classeRisco: 8,
      });

      await service.update({ id: 10, body: { ...body, produtoQuimicoId: 2 } });

      expect(prismaMock.cargaQuimicas.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: expect.objectContaining({
          produtoQuimicoId: 2,
          classeRiscoONU: 8,
        }),
      });
    });

    it('mantém a classe herdada quando o produto não mudou', async () => {
      prismaMock.cargaQuimicas.findUnique
        .mockResolvedValueOnce(carga(S.CADASTRADA))
        .mockResolvedValueOnce({
          ...carga(S.CADASTRADA),
          documentoCargases: [],
        });

      await service.update({ id: 10, body });

      expect(prismaMock.produtosQuimicos.findUnique).not.toHaveBeenCalled();
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
      expect(prismaMock.cargaQuimicas.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: expect.objectContaining({
          produtoQuimicoId: 1,
          classeRiscoONU: 3,
        }),
      });
    });

    it('recusa alterar carga em estado terminal', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.FINALIZADA),
      );

      await expect(service.update({ id: 10, body })).rejects.toThrow(
        ConflictException,
      );
    });

    it('valida o novo técnico ao trocar o responsável', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.user.findUnique.mockResolvedValue({
        id: 4,
        status: true,
        role: 'DESPACHANTE',
      });

      await expect(
        service.update({ id: 10, body: { ...body, responsavelTecnicoId: 4 } }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.cargaQuimicas.update).not.toHaveBeenCalled();
    });

    it('troca para outro técnico válido', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.user.findUnique.mockResolvedValue({
        id: 4,
        status: true,
        role: 'OPERADOR',
      });

      await service.update({
        id: 10,
        body: { ...body, responsavelTecnicoId: 4 },
      });

      expect(prismaMock.cargaQuimicas.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: expect.objectContaining({ responsavelTecnicoId: 4 }),
      });
    });
  });

  describe('status', () => {
    it('atualiza o status e registra o próximo step', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.CADASTRADA),
      );

      await service.transicionar({
        id: 10,
        statusDestino: S.EM_PREPARACAO,
        usuario: admin,
      });

      expect(prismaMock.cargaQuimicas.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { statusCarga: 'EM_PREPARACAO' },
      });
      expect(dadosDaUltimaMovimentacao()).toMatchObject({
        step: 2,
        statusAnterior: 'CADASTRADA',
        statusAtual: 'EM_PREPARACAO',
      });
    });

    it('inicia step em 1 quando o histórico não possui movimentações', async () => {
      prismaMock.cargaQuimicas.findUnique
        .mockResolvedValueOnce(carga(S.CADASTRADA))
        .mockResolvedValueOnce({
          ...carga(S.EM_PREPARACAO),
          documentoCargases: [],
        });
      prismaMock.movimentacoes.aggregate.mockResolvedValue({
        _max: { step: null },
      });

      await service.transicionar({
        id: 10,
        statusDestino: S.EM_PREPARACAO,
        usuario: admin,
      });

      expect(dadosDaUltimaMovimentacao()).toMatchObject({
        step: 1,
        notes: null,
      });
    });

    it('recusa transição fora do fluxo', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.CADASTRADA),
      );

      await expect(
        service.transicionar({
          id: 10,
          statusDestino: S.FINALIZADA,
          usuario: admin,
        }),
      ).rejects.toThrow(ConflictException);
      expect(prismaMock.cargaQuimicas.update).not.toHaveBeenCalled();
    });

    it('recusa movimentar carga bloqueada', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(carga(S.BLOQUEADA));

      await expect(
        service.transicionar({
          id: 10,
          statusDestino: S.EM_MOVIMENTACAO,
          usuario: admin,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('recusa finalizar carga em inspeção sem liberar', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO),
      );

      await expect(
        service.transicionar({
          id: 10,
          statusDestino: S.FINALIZADA,
          usuario: admin,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('recusa quem não atua na etapa', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.CADASTRADA),
      );

      await expect(
        service.transicionar({
          id: 10,
          statusDestino: S.EM_PREPARACAO,
          usuario: { id: 5, role: 'DESPACHANTE' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('devolve 404 para carga inexistente', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(null);

      await expect(
        service.transicionar({
          id: 99,
          statusDestino: S.EM_PREPARACAO,
          usuario: admin,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('liberação e bloqueio', () => {
    it('recusa liberar sem a documentação obrigatória', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO, [{ tipoDocumento: 'FISPQ', validado: true }]),
      );

      await expect(service.liberar({ id: 10, usuario: admin })).rejects.toThrow(
        /NOTA_FISCAL/,
      );
      expect(prismaMock.cargaQuimicas.update).not.toHaveBeenCalled();
    });

    it('recusa liberar com documento ainda não validado', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO, [
          { tipoDocumento: 'FISPQ', validado: true },
          { tipoDocumento: 'NOTA_FISCAL', validado: false },
        ]),
      );

      await expect(service.liberar({ id: 10, usuario: admin })).rejects.toThrow(
        ConflictException,
      );
    });

    it('libera com a documentação completa e validada', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO, docsOk),
      );

      await service.liberar({ id: 10, usuario: admin });

      expect(dadosDaUltimaMovimentacao()).toMatchObject({
        statusAnterior: 'EM_INSPECAO',
        statusAtual: 'LIBERADA',
      });
    });

    it('exige motivo para bloquear', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO),
      );

      await expect(
        service.bloquear({ id: 10, motivo: '   ', usuario: admin }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('cancelamento', () => {
    it('cancela com motivo e preserva o histórico', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(carga(S.LIBERADA));

      await service.cancelar({
        id: 10,
        motivo: 'Documento inválido',
        usuario: admin,
      });

      expect(prismaMock.cargaQuimicas.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { statusCarga: 'CANCELADA' },
      });
      expect(dadosDaUltimaMovimentacao()).toMatchObject({
        statusAtual: 'CANCELADA',
        notes: 'Documento inválido',
      });
    });

    it('exige motivo para cancelar', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(carga(S.LIBERADA));

      await expect(
        service.cancelar({ id: 10, motivo: '', usuario: admin }),
      ).rejects.toThrow(BadRequestException);
    });

    it('recusa cancelar carga finalizada', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.FINALIZADA),
      );

      await expect(
        service.cancelar({ id: 10, motivo: 'x', usuario: admin }),
      ).rejects.toThrow(ConflictException);
    });

    it('recusa cancelar carga já cancelada', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(carga(S.CANCELADA));

      await expect(
        service.cancelar({ id: 10, motivo: 'x', usuario: admin }),
      ).rejects.toThrow(ConflictException);
    });

    it('despachante não pode cancelar', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(carga(S.LIBERADA));

      await expect(
        service.cancelar({
          id: 10,
          motivo: 'x',
          usuario: { id: 7, role: 'DESPACHANTE' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('documentos', () => {
    it('registra documento como não validado', async () => {
      const arquivo = Buffer.from('%PDF-1.7 conteúdo');
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.documentoCargas.findFirst.mockResolvedValue(null);
      prismaMock.documentoCargas.create.mockResolvedValue({
        id: 3,
        tipoDocumento: 'FISPQ',
        validado: false,
      });

      await service.adicionarDocumento({
        id: 10,
        tipoDocumento: TipoDocumentoEnum.FISPQ,
        arquivo,
      });

      expect(prismaMock.documentoCargas.create).toHaveBeenCalledWith({
        data: {
          cargaQuimicaId: 10,
          tipoDocumento: 'FISPQ',
          validado: false,
        },
      });
      expect(mkdir).toHaveBeenCalledWith(
        join(process.cwd(), 'public', 'docs', '10'),
        { recursive: true },
      );
      expect(writeFile).toHaveBeenCalledWith(
        join(process.cwd(), 'public', 'docs', '10', 'documento-3.pdf'),
        arquivo,
      );
    });

    it('remove o registro quando não consegue salvar o arquivo', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.documentoCargas.findFirst.mockResolvedValue(null);
      prismaMock.documentoCargas.create.mockResolvedValue({ id: 3 });
      vi.mocked(writeFile).mockRejectedValue(new Error('Falha ao gravar'));

      await expect(
        service.adicionarDocumento({
          id: 10,
          tipoDocumento: TipoDocumentoEnum.FISPQ,
          arquivo: Buffer.from('%PDF-1.7'),
        }),
      ).rejects.toThrow('Falha ao gravar');
      expect(prismaMock.documentoCargas.delete).toHaveBeenCalledWith({
        where: { id: 3 },
      });
    });

    it('recusa documento duplicado', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_PREPARACAO),
      );
      prismaMock.documentoCargas.findFirst.mockResolvedValue({ id: 1 });

      await expect(
        service.adicionarDocumento({
          id: 10,
          tipoDocumento: TipoDocumentoEnum.FISPQ,
          arquivo: Buffer.from('%PDF-1.7'),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('recusa adicionar documento a carga em estado terminal', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.FINALIZADA),
      );

      await expect(
        service.adicionarDocumento({
          id: 10,
          tipoDocumento: TipoDocumentoEnum.FISPQ,
          arquivo: Buffer.from('%PDF-1.7'),
        }),
      ).rejects.toThrow(ConflictException);
      expect(prismaMock.documentoCargas.create).not.toHaveBeenCalled();
    });

    it('retorna o PDF apenas quando o documento pertence à carga', async () => {
      const arquivo = Buffer.from('%PDF-1.7 conteúdo');
      prismaMock.documentoCargas.findFirst.mockResolvedValue({ id: 3 });
      vi.mocked(readFile).mockResolvedValue(arquivo);

      await expect(
        service.obterArquivoDocumento({ id: 10, docId: 3 }),
      ).resolves.toEqual(arquivo);
      expect(prismaMock.documentoCargas.findFirst).toHaveBeenCalledWith({
        where: { id: 3, cargaQuimicaId: 10 },
        select: { id: true },
      });
      expect(readFile).toHaveBeenCalledWith(
        join(process.cwd(), 'public', 'docs', '10', 'documento-3.pdf'),
      );
    });

    it('devolve 404 para documento sem arquivo ou de outra carga', async () => {
      prismaMock.documentoCargas.findFirst.mockResolvedValue(null);

      await expect(
        service.obterArquivoDocumento({ id: 10, docId: 99 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('valida documento da carga', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO),
      );
      prismaMock.documentoCargas.findFirst.mockResolvedValue({
        id: 1,
        tipoDocumento: 'FISPQ',
      });
      prismaMock.documentoCargas.update.mockResolvedValue({
        id: 1,
        tipoDocumento: 'FISPQ',
        validado: true,
      });

      await service.validarDocumento({ id: 10, docId: 1 });

      expect(prismaMock.documentoCargas.update).toHaveBeenCalledWith({
        where: { id: 1 },
        data: { validado: true },
      });
    });

    it('devolve 404 para documento de outra carga', async () => {
      prismaMock.cargaQuimicas.findUnique.mockResolvedValue(
        carga(S.EM_INSPECAO),
      );
      prismaMock.documentoCargas.findFirst.mockResolvedValue(null);

      await expect(
        service.validarDocumento({ id: 10, docId: 99 }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
