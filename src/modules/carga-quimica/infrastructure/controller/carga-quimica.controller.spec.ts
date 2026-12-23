import { Test, TestingModule } from '@nestjs/testing';
import { RolesEnum } from '../../../../infra/security/enums/roles.enum.js';
import { StatusCargaEnum } from '../../domain/value-objects/status-carga.enum.js';
import { TipoDocumentoEnum } from '../../domain/value-objects/tipo-documento.enum.js';
import { CargaQuimicaService } from '../../application/carga-quimica.service.js';
import { CargaQuimicaController } from './carga-quimica.controller.js';
import { UnidadeMedidaEnum } from '../../domain/value-objects/unidade-medida.enum.js';

describe('CargaQuimicaController', () => {
  let controller: CargaQuimicaController;
  const serviceMock = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    historico: vi.fn(),
    update: vi.fn(),
    transicionar: vi.fn(),
    bloquear: vi.fn(),
    liberar: vi.fn(),
    cancelar: vi.fn(),
    adicionarDocumento: vi.fn(),
    obterArquivoDocumento: vi.fn(),
    validarDocumento: vi.fn(),
  };
  const body = {
    produtoQuimicoId: 1,
    quantidade: 100,
    unidadeMedida: UnidadeMedidaEnum.QUILOGRAMA,
    origem: 'Rotterdam',
    destino: 'Santos',
    responsavelTecnicoId: 3,
  };
  const req = { user: { id: 8, role: RolesEnum.ADMINISTRADOR } };

  beforeEach(async () => {
    vi.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CargaQuimicaController],
      providers: [{ provide: CargaQuimicaService, useValue: serviceMock }],
    }).compile();

    controller = module.get(CargaQuimicaController);
  });

  it('encaminha body e usuário ao criar carga', async () => {
    const result = { id: 10 };
    serviceMock.create.mockResolvedValue(result);

    await expect(controller.create(body, req)).resolves.toBe(result);
    expect(serviceMock.create).toHaveBeenCalledWith({
      body,
      usuario: req.user,
    });
  });

  it('encaminha paginação e ordenação e devolve a página de cargas', async () => {
    const paginatedSort = { page: 2, limit: 5, column: 'id', order: 'desc' };
    const result = { data: [], page: 2, limit: 5, total: 0, totalPages: 0 };
    serviceMock.findAll.mockResolvedValue(result);

    await expect(controller.findAll(paginatedSort)).resolves.toBe(result);
    expect(serviceMock.findAll).toHaveBeenCalledWith({ paginatedSort });
  });

  it('encaminha id para busca da carga', async () => {
    serviceMock.findOne.mockResolvedValue({ id: 10 });

    await expect(controller.findOne(10)).resolves.toEqual({ id: 10 });
    expect(serviceMock.findOne).toHaveBeenCalledWith({ id: 10 });
  });

  it('encaminha id e paginação e devolve a página do histórico', async () => {
    const paginatedSort = { page: 2, limit: 5, column: 'id', order: 'asc' };
    const result = { data: [], page: 2, limit: 5, total: 0, totalPages: 0 };
    serviceMock.historico.mockResolvedValue(result);

    await expect(controller.historico(10, paginatedSort)).resolves.toBe(result);
    expect(serviceMock.historico).toHaveBeenCalledWith({
      id: 10,
      paginatedSort,
    });
  });

  it('encaminha id e dados ao atualizar carga', async () => {
    serviceMock.update.mockResolvedValue({ id: 10 });

    await expect(controller.update(10, body)).resolves.toEqual({ id: 10 });
    expect(serviceMock.update).toHaveBeenCalledWith({ id: 10, body });
  });

  it('encaminha status, motivo e usuário ao atualizar etapa', async () => {
    const statusBody = {
      statusCarga: StatusCargaEnum.EM_PREPARACAO,
      motivo: 'Aprovada',
    };
    serviceMock.transicionar.mockResolvedValue({ id: 10 });

    await expect(
      controller.atualizarStatus(10, statusBody, req),
    ).resolves.toEqual({ id: 10 });
    expect(serviceMock.transicionar).toHaveBeenCalledWith({
      id: 10,
      statusDestino: statusBody.statusCarga,
      motivo: statusBody.motivo,
      usuario: req.user,
    });
  });

  it('encaminha bloqueio e cancelamento com usuário e motivo', async () => {
    const motivo = { motivo: 'Documentação inconsistente' };
    serviceMock.bloquear.mockResolvedValue({ id: 10 });
    serviceMock.cancelar.mockResolvedValue({ id: 10 });

    await controller.bloquear(10, motivo, req);
    await controller.cancelar(10, motivo, req);

    expect(serviceMock.bloquear).toHaveBeenCalledWith({
      id: 10,
      motivo: motivo.motivo,
      usuario: req.user,
    });
    expect(serviceMock.cancelar).toHaveBeenCalledWith({
      id: 10,
      motivo: motivo.motivo,
      usuario: req.user,
    });
  });

  it('encaminha liberação com usuário', async () => {
    serviceMock.liberar.mockResolvedValue({ id: 10 });

    await controller.liberar(10, req);

    expect(serviceMock.liberar).toHaveBeenCalledWith({
      id: 10,
      usuario: req.user,
    });
  });

  it('encaminha registro e validação de documentos', async () => {
    const documentBody = { tipoDocumento: TipoDocumentoEnum.FISPQ };
    const pdf = Buffer.from('%PDF-1.7 conteúdo');
    const arquivo = {
      fieldname: 'arquivo',
      originalname: 'documento.pdf',
      encoding: '7bit',
      mimetype: 'application/pdf',
      size: pdf.length,
      destination: '',
      filename: '',
      path: '',
      buffer: pdf,
    };
    serviceMock.adicionarDocumento.mockResolvedValue({ id: 3 });
    serviceMock.obterArquivoDocumento.mockResolvedValue(arquivo.buffer);
    serviceMock.validarDocumento.mockResolvedValue({ id: 3, validado: true });

    await expect(
      controller.adicionarDocumento(10, documentBody, arquivo),
    ).resolves.toEqual({ id: 3 });
    const arquivoRetornado = await controller.obterArquivoDocumento(10, 3);
    await expect(controller.validarDocumento(10, 3)).resolves.toEqual({
      id: 3,
      validado: true,
    });
    expect(serviceMock.adicionarDocumento).toHaveBeenCalledWith({
      id: 10,
      tipoDocumento: TipoDocumentoEnum.FISPQ,
      arquivo: arquivo.buffer,
    });
    expect(serviceMock.obterArquivoDocumento).toHaveBeenCalledWith({
      id: 10,
      docId: 3,
    });
    expect(arquivoRetornado.getHeaders()).toMatchObject({
      type: 'application/pdf',
      disposition: 'attachment; filename="documento-3.pdf"',
    });
    expect(serviceMock.validarDocumento).toHaveBeenCalledWith({
      id: 10,
      docId: 3,
    });
  });

  it('recusa ausência de PDF e conteúdo que não seja PDF', async () => {
    const documentBody = { tipoDocumento: TipoDocumentoEnum.FISPQ };
    const invalidArquivo = {
      fieldname: 'arquivo',
      originalname: 'documento.pdf',
      encoding: '7bit',
      mimetype: 'application/pdf',
      size: 9,
      destination: '',
      filename: '',
      path: '',
      buffer: Buffer.from('não é PDF'),
    };

    await expect(
      controller.adicionarDocumento(10, documentBody),
    ).rejects.toThrow('O arquivo PDF é obrigatório.');
    await expect(
      controller.adicionarDocumento(10, documentBody, invalidArquivo),
    ).rejects.toThrow('O arquivo enviado deve ser um PDF válido.');
    expect(serviceMock.adicionarDocumento).not.toHaveBeenCalled();
  });
});
