/**
 * Тесты ключей кэша ингредиентов и рецептов (этап 4, §7.1).
 *
 * Проверяются формат ключей, канонизация фильтров и — главное — правило
 * инвалидации: ключи заказов (`orders|`, `today|`, `calendar|`) не пересекаются
 * с префиксами рецептов, поэтому инвалидация рецептов не может пометить
 * устаревшими снимки заказов.
 */

import { calendarQueryKey, ordersQueryKey, todayQueryKey } from '@/features/orders/keys';

import {
  ingredientKey,
  ingredientsListKey,
  ingredientsOptionKey,
  INGREDIENTS_PREFIX,
  RECIPES_PREFIX,
  recipeCostKey,
  recipeProductKey,
} from '../keys';
import { RECIPE_CACHE_PREFIXES } from '../store';

describe('ключи кэша ингредиентов', () => {
  it('включает в ключ списка все условия выборки', () => {
    const key = ingredientsListKey({ status: 'archived', query: 'Сахар', sort: 'price_desc' });
    expect(key).toBe('ingredients|list|archived|сахар|price_desc');
  });

  it('подставляет статус и порядок по умолчанию', () => {
    expect(ingredientsListKey()).toBe('ingredients|list|active||name_asc');
  });

  it('нормализует регистр поиска и пробелы, чтобы не плодить ключи', () => {
    expect(ingredientsListKey({ query: '  Сахар  ' })).toBe(ingredientsListKey({ query: 'сахар' }));
  });

  it('различает разные фильтры', () => {
    expect(ingredientsListKey({ status: 'active' })).not.toBe(
      ingredientsListKey({ status: 'archived' }),
    );
  });

  it('строит ключ карточки и вариантов поиска', () => {
    expect(ingredientKey('i1')).toBe('ingredients|item|i1');
    expect(ingredientsOptionKey(' Сахар ', 10)).toBe('ingredients|option|сахар|10');
    expect(ingredientsOptionKey('', 20)).toBe('ingredients|option||20');
  });
});

describe('ключи кэша рецептов', () => {
  it('строит ключ рецепта изделия и авто-себестоимости', () => {
    expect(recipeProductKey('p1')).toBe('recipes|product|p1');
    expect(recipeCostKey('p1')).toBe('recipes|cost|p1');
  });

  it('ключи рецептов лежат под префиксом recipes|', () => {
    expect(recipeProductKey('p1').startsWith(RECIPES_PREFIX)).toBe(true);
    expect(recipeCostKey('p1').startsWith(RECIPES_PREFIX)).toBe(true);
  });

  it('ключи ингредиентов лежат под префиксом ingredients|', () => {
    for (const key of [ingredientsListKey(), ingredientKey('i1'), ingredientsOptionKey('', 20)]) {
      expect(key.startsWith(INGREDIENTS_PREFIX)).toBe(true);
    }
  });
});

describe('правило инвалидации: заказы не инвалидируются', () => {
  const orderKeys = [
    ordersQueryKey({}),
    todayQueryKey('2026-12-05'),
    calendarQueryKey('2026-12-05'),
  ];

  it('префиксы рецептов не пересекаются с ключами заказов', () => {
    for (const orderKey of orderKeys) {
      for (const prefix of RECIPE_CACHE_PREFIXES) {
        expect(orderKey.startsWith(prefix)).toBe(false);
      }
    }
  });

  it('набор префиксов инвалидации — ровно ингредиенты и рецепты, без заказов', () => {
    expect([...RECIPE_CACHE_PREFIXES].sort()).toEqual([INGREDIENTS_PREFIX, RECIPES_PREFIX].sort());
    for (const prefix of RECIPE_CACHE_PREFIXES) {
      expect(prefix.startsWith('orders|')).toBe(false);
      expect(prefix.startsWith('today|')).toBe(false);
      expect(prefix.startsWith('calendar|')).toBe(false);
    }
  });

  it('ни один ключ рецептов не совпадает с ключом заказа', () => {
    const recipeKeys = [
      ingredientsListKey(),
      ingredientKey('i1'),
      ingredientsOptionKey('', 20),
      recipeProductKey('p1'),
      recipeCostKey('p1'),
    ];

    for (const orderKey of orderKeys) {
      expect(recipeKeys.includes(orderKey)).toBe(false);
    }
  });
});
