import {
  CATALOG_SORT_OPTIONS,
  CATALOG_STATUS_OPTIONS,
  catalogSortLabel,
  catalogStatusLabel,
  hasActiveCatalogFilters,
  productsCountLabel,
} from '../catalogList';

describe('подписи фильтров каталога', () => {
  it('называет статусы человеческими словами', () => {
    expect(catalogStatusLabel('active')).toBe('Действующие');
    expect(catalogStatusLabel('archived')).toBe('Архив');
    expect(catalogStatusLabel('all')).toBe('Все');
  });

  it('возвращает подпись порядка и подставляет порядок по умолчанию', () => {
    expect(catalogSortLabel('price_asc')).toBe('Сначала дешёвые');
    expect(catalogSortLabel(undefined)).toBe('По названию');
  });

  it('предлагает все варианты фильтра и порядка', () => {
    expect(CATALOG_STATUS_OPTIONS.map((option) => option.value)).toEqual([
      'active',
      'archived',
      'all',
    ]);
    expect(CATALOG_SORT_OPTIONS.map((option) => option.value)).toContain('created_desc');
  });
});

describe('активность фильтров каталога', () => {
  it('считает состояние по умолчанию «без фильтров»', () => {
    expect(hasActiveCatalogFilters({ status: 'active', sort: 'name_asc' })).toBe(false);
  });

  it('замечает поиск, категорию, архив и порядок', () => {
    expect(hasActiveCatalogFilters({ query: 'мед' })).toBe(true);
    expect(hasActiveCatalogFilters({ category: 'Торты' })).toBe(true);
    expect(hasActiveCatalogFilters({ status: 'archived' })).toBe(true);
    expect(hasActiveCatalogFilters({ sort: 'price_desc' })).toBe(true);
  });

  it('не считает фильтром пустую строку и пробелы', () => {
    expect(hasActiveCatalogFilters({ query: '   ', category: '  ' })).toBe(false);
  });
});

describe('склонение слова «изделие»', () => {
  it('подбирает форму по числу', () => {
    expect(productsCountLabel(1)).toBe('1 изделие');
    expect(productsCountLabel(2)).toBe('2 изделия');
    expect(productsCountLabel(5)).toBe('5 изделий');
    expect(productsCountLabel(11)).toBe('11 изделий');
    expect(productsCountLabel(21)).toBe('21 изделие');
    expect(productsCountLabel(22)).toBe('22 изделия');
  });
});
