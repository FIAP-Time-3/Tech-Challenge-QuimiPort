import { buildSearchFilter } from './paginated-sort.utils.js';

describe('buildSearchFilter', () => {
  it('retorna undefined quando search é ausente, vazio ou só espaços', () => {
    expect(buildSearchFilter(undefined, ['nome'])).toBeUndefined();
    expect(buildSearchFilter('', ['nome'])).toBeUndefined();
    expect(buildSearchFilter('   ', ['nome'])).toBeUndefined();
    expect(buildSearchFilter('termo', [])).toBeUndefined();
  });

  it('gera filtro OR case-insensitive para colunas diretas e aninhadas', () => {
    expect(
      buildSearchFilter('  santos  ', [
        'origem',
        'destino',
        'produtoQuimico.nome',
      ]),
    ).toEqual({
      OR: [
        { origem: { contains: 'santos', mode: 'insensitive' } },
        { destino: { contains: 'santos', mode: 'insensitive' } },
        {
          produtoQuimico: {
            nome: { contains: 'santos', mode: 'insensitive' },
          },
        },
      ],
    });
  });
});
