import { catalogListKey, catalogProductKey } from '../keys';

describe('ключи кэша каталога', () => {
  it('включает в ключ все условия выборки', () => {
    const key = catalogListKey({ status: 'archived', category: 'Торты', sort: 'price_desc' });
    expect(key).toBe('catalog|list|archived|Торты||price_desc');
  });

  it('подставляет статус и порядок по умолчанию', () => {
    expect(catalogListKey()).toBe('catalog|list|active|||name_asc');
  });

  it('нормализует регистр поиска и пробелы, чтобы не плодить ключи', () => {
    expect(catalogListKey({ query: '  Медовик  ' })).toBe(catalogListKey({ query: 'медовик' }));
  });

  it('различает разные фильтры', () => {
    expect(catalogListKey({ status: 'active' })).not.toBe(catalogListKey({ status: 'archived' }));
  });

  it('строит ключ изделия по идентификатору', () => {
    expect(catalogProductKey('p1')).toBe('catalog|product|p1');
  });
});
