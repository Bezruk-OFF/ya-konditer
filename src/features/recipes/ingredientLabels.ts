/**
 * Подписи, разбор и форматирование представления справочника ингредиентов
 * (этап 4, §7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Модуль чистый: без React и без базы. Здесь живут слова, которые видит
 * кондитер, — подписи единиц измерения, варианты фильтров и порядка,
 * русское склонение слова «ингредиент». Отдельный модуль нужен по той же
 * причине, что и [`catalogList.ts`](../catalog/catalogList.ts): одна и та же
 * подпись не должна расходиться между списком, карточкой и редактором рецепта.
 *
 * Разбор и печать количества тоже здесь: количество в рецепте вводят строкой
 * («1000», «0,5»), а хранят числом. Одна терпимая к записи кондитера функция
 * превращает текст в число и обратно, поэтому форма ингредиента и строки
 * рецепта понимают ввод одинаково.
 */

import type {
  IngredientFilters,
  IngredientSort,
  IngredientStatus,
} from '@/data/repositories/ingredients';
import { UNITS, areUnitsCompatible, baseUnitOf, unitDimension } from '@/domain/units';
import type { Unit } from '@/domain/units';

/** Подписи единиц измерения. Единственное место, где `Unit` становится словом. */
export const UNIT_LABELS: Record<Unit, string> = {
  pcs: 'шт.',
  kg: 'кг',
  g: 'г',
  l: 'л',
  ml: 'мл',
};

/**
 * Единицы для поля базовой единицы ингредиента.
 *
 * Здесь только базовые единицы: грамм, миллилитр, штука. Кило- и литровые
 * единицы в этом поле дали бы цену в 1000 раз больше: формула себестоимости
 * и репозиторий трактуют `ingredients.unit` как единицу цены ровно как она
 * есть (§3). Для крупных фасовок служит отдельный выбор единицы фасовки ниже —
 * она пересчитывается в базовую до записи.
 */
export const BASE_UNIT_OPTIONS: readonly Unit[] = ['g', 'ml', 'pcs'];

/** Единицы, в которых можно указывать размер фасовки при базовой `base`. */
export function packageUnitOptions(base: Unit): Unit[] {
  return UNIT_LABELS_BY_DIMENSION[unitDimension(base)];
}

/** Единицы измерения по величине — от мелкой к крупной, привычный порядок. */
const UNIT_LABELS_BY_DIMENSION: Record<ReturnType<typeof unitDimension>, Unit[]> = {
  mass: ['g', 'kg'],
  volume: ['ml', 'l'],
  pieces: ['pcs'],
};

/** Подпись единицы измерения. */
export function unitLabel(unit: Unit): string {
  return UNIT_LABELS[unit];
}

/** Подпись базовой единицы ингредиента; для показа «цена за 1 …». */
export function baseUnitLabel(unit: Unit): string {
  return UNIT_LABELS[baseUnitOf(unit)];
}

/**
 * Подпись фасовки: размер в базовой единице с единицей измерения —
 * «1 кг», «1000 г», «10 шт.».
 *
 * `packSize` хранится в базовой единице ингредиента; для компактности крупные
 * размеры показываются в килограммах/литрах (правка №1 EDIT-6, §4). Помощник
 * держит формат в одном месте, чтобы строку не собирали в JSX.
 */
export function packageLabel(packSize: number, unit: Unit): string {
  const base = baseUnitOf(unit);
  // Крупную базовую фасовку (≥ 1000 г/мл) показываем в кг/л — привычнее глазу.
  if ((base === 'g' || base === 'ml') && Number.isFinite(packSize) && packSize >= 1000) {
    const big = base === 'g' ? 'kg' : 'l';
    return `${formatQuantity(packSize / 1000)} ${UNIT_LABELS[big]}`;
  }
  return `${formatQuantity(packSize)} ${UNIT_LABELS[base]}`;
}

/**
 * Родительный падеж единицы с числительным «одного/одной»: «одного килограмма».
 * Нужен для подписи себестоимости на единицу выхода: кондитер задаёт выход
 * в кг или шт., и подпись «Себестоимость одного изделия» сбивала бы с толку —
 * правильнее «Себестоимость одного килограмма».
 */
const UNIT_COST_PHRASE: Record<Unit, string> = {
  g: 'одного грамма',
  kg: 'одного килограмма',
  ml: 'одного миллилитра',
  l: 'одного литра',
  pcs: 'одной штуки',
};

/** Подпись себестоимости на единицу выхода: «Себестоимость одного килограмма». */
export function unitCostLabel(unit: Unit): string {
  return `Себестоимость ${UNIT_COST_PHRASE[unit]}`;
}

/**
 * Подпись «в скольких» для количества: «2 кг», «500 г», «3 шт.».
 * Округление до тысячных убирает хвост деления при пересчёте единиц.
 */
export function labeledQuantity(value: number, unit: Unit): string {
  return `${formatQuantity(value)} ${UNIT_LABELS[unit]}`;
}

/**
 * Единицы, совместимые по величине с базовой единицей ингредиента.
 *
 * Строка рецепта может измеряться только в единицах той же величины: `kg`
 * к `ml` даёт ошибку валидации (§3), поэтому несовместимые варианты даже не
 * предлагаются — молчаливый выбор «похожего» числа запрещён.
 */
export function compatibleUnits(base: Unit): Unit[] {
  return UNITS.filter((unit) => areUnitsCompatible(unit, base));
}

/**
 * Печатает количество без лишних нулей: `1000` — «1000», `0.5` — «0,5».
 * Запятая — привычный кондитеру десятичный разделитель.
 */
export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded).replace('.', ',');
}

/**
 * Разбирает введённое количество: «1000», «0,5», « 250 ».
 *
 * Терпимо к запятой и пробелам, но не пропускает мусор: `null` означает
 * «не число», и форма показывает понятную подсказку, а не отправляет `NaN`
 * в репозиторий. Ноль остаётся числом — правило «больше нуля» проверяет
 * вызывающий код, которому виднее формулировка ошибки.
 */
export function parseQuantityInput(raw: string): number | null {
  const cleaned = raw.replace(/\s|\u00A0/g, '').replace(',', '.');
  if (cleaned === '') return null;
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '.') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Варианты фильтра по статусу в порядке показа: сначала рабочие. */
export const INGREDIENT_STATUS_OPTIONS: readonly { value: IngredientStatus; label: string }[] = [
  { value: 'active', label: 'Действующие' },
  { value: 'archived', label: 'Архив' },
  { value: 'all', label: 'Все' },
];

/** Варианты порядка строк: от привычного «по названию» к редким. */
export const INGREDIENT_SORT_OPTIONS: readonly { value: IngredientSort; label: string }[] = [
  { value: 'name_asc', label: 'По названию' },
  { value: 'price_asc', label: 'Сначала дешёвые' },
  { value: 'price_desc', label: 'Сначала дорогие' },
];

/** Подписи порядка строк; отсутствующий порядок — «по названию». */
const SORT_LABELS: Record<IngredientSort, string> = {
  name_asc: 'По названию',
  price_asc: 'Сначала дешёвые',
  price_desc: 'Сначала дорогие',
};

/** Подпись порядка строк для чипа фильтра. */
export function ingredientSortLabel(sort: IngredientSort | undefined): string {
  return SORT_LABELS[sort ?? 'name_asc'];
}

/**
 * Заданы ли условия, отличные от состояния по умолчанию.
 * Нужно, чтобы предлагать «Сбросить» только когда есть что сбрасывать.
 */
export function hasActiveIngredientFilters(filters: IngredientFilters): boolean {
  return (
    (filters.query ?? '').trim() !== '' ||
    (filters.status ?? 'active') !== 'active' ||
    (filters.sort ?? 'name_asc') !== 'name_asc'
  );
}

/** Русское склонение слова «ингредиент» по числу. */
export function ingredientsCountLabel(count: number): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  const word =
    mod100 >= 11 && mod100 <= 14
      ? 'ингредиентов'
      : mod10 === 1
        ? 'ингредиент'
        : mod10 >= 2 && mod10 <= 4
          ? 'ингредиента'
          : 'ингредиентов';

  return `${count} ${word}`;
}

/** Русское склонение слова «рецепт» по числу — для диалога смены цены. */
export function recipesCountLabel(count: number): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  const word =
    mod100 >= 11 && mod100 <= 14
      ? 'рецептов'
      : mod10 === 1
        ? 'рецепт'
        : mod10 >= 2 && mod10 <= 4
          ? 'рецепта'
          : 'рецептов';

  return `${count} ${word}`;
}
