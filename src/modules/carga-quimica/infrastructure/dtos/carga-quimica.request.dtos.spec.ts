import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { StatusCargaEnum } from '../../domain/value-objects/status-carga.enum.js';
import { TipoDocumentoEnum } from '../../domain/value-objects/tipo-documento.enum.js';
import { UnidadeMedidaEnum } from '../../domain/value-objects/unidade-medida.enum.js';
import {
  CreateDocumentoDto,
  CreateOrUpdateCargaQuimicaDto,
  MotivoDto,
  UpdateStatusDto,
} from './carga-quimica.request.dtos.js';

const valido = {
  produtoQuimicoId: 1,
  quantidade: 10,
  unidadeMedida: 'kg',
  origem: 'Rotterdam',
  destino: 'Santos',
  responsavelTecnicoId: 3,
};

async function camposInvalidos(dados: Record<string, unknown>) {
  const erros = await validate(
    plainToInstance(CreateOrUpdateCargaQuimicaDto, dados),
  );
  return erros.map((erro) => erro.property);
}

describe('validação do cadastro de carga', () => {
  it('aceita dados válidos', async () => {
    expect(await camposInvalidos(valido)).toEqual([]);
  });

  it.each([12.5, 0.75, 0.001, 100])(
    'aceita quantidade válida %s',
    async (quantidade) => {
      expect(await camposInvalidos({ ...valido, quantidade })).toEqual([]);
    },
  );

  it.each([0, -5, -0.1])(
    'recusa quantidade %s com mensagem em português',
    async (quantidade) => {
      const erros = await validate(
        plainToInstance(CreateOrUpdateCargaQuimicaDto, {
          ...valido,
          quantidade,
        }),
      );
      const erroQuantidade = erros.find(
        (erro) => erro.property === 'quantidade',
      );

      expect(erroQuantidade).toBeDefined();
      expect(Object.values(erroQuantidade?.constraints ?? {})).toContain(
        'quantidade deve ser maior que zero',
      );
    },
  );

  it.each([12.1234, 0.0001, '12.5', 'abc', Number.NaN])(
    'recusa quantidade inválida %s com mensagem em português',
    async (quantidade) => {
      const erros = await validate(
        plainToInstance(CreateOrUpdateCargaQuimicaDto, {
          ...valido,
          quantidade,
        }),
      );
      const erroQuantidade = erros.find(
        (erro) => erro.property === 'quantidade',
      );

      expect(erroQuantidade).toBeDefined();
      expect(Object.values(erroQuantidade?.constraints ?? {})).toContain(
        'quantidade deve ser um número válido com até 3 casas decimais',
      );
    },
  );

  it.each(Object.values(UnidadeMedidaEnum))(
    'aceita unidade de medida válida %s',
    async (unidadeMedida) => {
      expect(await camposInvalidos({ ...valido, unidadeMedida })).toEqual([]);
    },
  );

  it.each(['KG', 'l', 'quilos', 'abc', ''])(
    'recusa unidade de medida inválida %s',
    async (unidadeMedida) => {
      expect(await camposInvalidos({ ...valido, unidadeMedida })).toContain(
        'unidadeMedida',
      );
    },
  );

  it.each([
    'produtoQuimicoId',
    'unidadeMedida',
    'origem',
    'destino',
    'responsavelTecnicoId',
  ])('recusa carga sem %s', async (campo) => {
    const dados: Record<string, unknown> = { ...valido };
    delete dados[campo];

    expect(await camposInvalidos(dados)).toContain(campo);
  });

  it('recusa responsável técnico que não seja um id numérico', async () => {
    expect(
      await camposInvalidos({ ...valido, responsavelTecnicoId: 'Maria' }),
    ).toContain('responsavelTecnicoId');
  });

  it.each([0, -1])(
    'recusa responsável técnico com id %s',
    async (responsavelTecnicoId) => {
      expect(
        await camposInvalidos({ ...valido, responsavelTecnicoId }),
      ).toContain('responsavelTecnicoId');
    },
  );

  it('recusa o campo antigo responsavelTecnico (texto)', async () => {
    const erros = await validate(
      plainToInstance(CreateOrUpdateCargaQuimicaDto, {
        ...valido,
        responsavelTecnico: 'Maria Souza',
      }),
      { whitelist: true, forbidNonWhitelisted: true },
    );

    expect(erros.map((erro) => erro.property)).toContain('responsavelTecnico');
  });

  it('aceita data de entrada opcional no formato Date', async () => {
    const errors = await validate(
      plainToInstance(CreateOrUpdateCargaQuimicaDto, {
        ...valido,
        dataEntrada: '2026-10-31T12:00:00.000Z',
      }),
    );

    expect(errors.map((error) => error.property)).toEqual([]);
  });

  it('recusa data de entrada inválida', async () => {
    const errors = await validate(
      plainToInstance(CreateOrUpdateCargaQuimicaDto, {
        ...valido,
        dataEntrada: 'not-a-date',
      }),
    );

    expect(errors.map((error) => error.property)).toContain('dataEntrada');
  });
});

describe('validação dos DTOs de movimentação e documentos', () => {
  it('aceita status válido e motivo opcional', async () => {
    const errors = await validate(
      plainToInstance(UpdateStatusDto, {
        statusCarga: StatusCargaEnum.EM_PREPARACAO,
      }),
    );

    expect(errors.map((error) => error.property)).toEqual([]);
  });

  it('recusa status fora do fluxo conhecido', async () => {
    const errors = await validate(
      plainToInstance(UpdateStatusDto, { statusCarga: 'INVALIDO' }),
    );

    expect(errors.map((error) => error.property)).toContain('statusCarga');
  });

  it('aceita motivo e tipo de documento válidos', async () => {
    const motivoErrors = await validate(
      plainToInstance(MotivoDto, { motivo: 'Ajuste documental' }),
    );
    const documentErrors = await validate(
      plainToInstance(CreateDocumentoDto, {
        tipoDocumento: TipoDocumentoEnum.FISPQ,
      }),
    );

    expect(motivoErrors).toEqual([]);
    expect(documentErrors).toEqual([]);
  });

  it('recusa motivo vazio e tipo de documento desconhecido', async () => {
    const motivoErrors = await validate(
      plainToInstance(MotivoDto, { motivo: '' }),
    );
    const documentErrors = await validate(
      plainToInstance(CreateDocumentoDto, { tipoDocumento: 'UNKNOWN' }),
    );

    expect(motivoErrors.map((error) => error.property)).toContain('motivo');
    expect(documentErrors.map((error) => error.property)).toContain(
      'tipoDocumento',
    );
  });
});
