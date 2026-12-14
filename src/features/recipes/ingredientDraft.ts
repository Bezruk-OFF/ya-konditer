/**
 * Черновик формы ингредиента (этап 4, §7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Черновик — обычные данные: название, базовая единица, цена фасовки строкой,
 * размер фасовки строкой и поставщик. Модель отделена от компонента и умеет:
 *
 * - собираться из ингредиента (`draftFromIngredient`);
 * - проверяться без React (`evaluateIngredientDraft`) — поля формы и план записи;
 * - превращать правки во вход репозитория (`toCreateIngredientInput` /
 *   `toUpdateIngredientInput`);
 * - показывать вычисляемую цену за базовую единицу тем же доменным расчётом,
 *   которым её материализует репозиторий ([`baseUnitPriceKopecks`](../../domain/units.ts)).
 *
 * Деньги вводятся и разбираются доменным [`parseAmountToKopecks`](../../domain/money.ts):
 * форма не считает деньги сама, а показывает копейки через `MoneyText`.
 * Размер фасовки — не деньги, а количество, поэтому разбирается терпимым
 * [`parseQuantityInput`](ingredientLabels.ts) из общего модуля подписей.
 */

import type {
  CreateIngredientInput,
  IngredientView,
  UpdateIngredientInput,
} from '@/data/repositories/ingredients';
import { parseAmountToKopecks } from '@/domain/money';
import { areUnitsCompatible, baseUnitOf, baseUnitPriceKopecks, toBaseUnits } from '@/domain/units';
import type { Unit } from '@/domain/units';

import { formatQuantity, parseQuantityInput, unitLabel } from './ingredientLabels';

/** Черновик формы ингредиента. */
export interface IngredientDraft {
  name: string;
  /** Базовая единица измерения: `g`, `ml`, `pcs`, `kg`, `l`. */
  /** Базовое значение цены: где хранится цена за единицу (`g`/`ml`/`pcs`). */
  unit: Unit;
  /** Цена за фасовку как её набрал кондитер: «250», «250,50», пусто. */
  packPrice: string;
  /** Размер фасовки в единице `packageUnit`: «1000», «0,5». */
  packSize: string;
  /**
   * Единица, в которой указан размер фасовки: «кг», «г», «л», «мл», «шт.».
   * По умолчанию — естественная для фасовки единица (кг/л/шт.). Перед записью
   * размер приводится к базовой единице ингредиента, поэтому кондитер может
   * вписать «1» и выбрать «кг» — в базу уйдёт «1000 г», а не «1».
   */
  packageUnit: Unit;
  supplier: string;
}

/** Пустой черновик нового ингредиента: граммы, фасовка 1 кг. */
export function emptyIngredientDraft(): IngredientDraft {
  return { name: '', unit: 'g', packPrice: '', packSize: '1', packageUnit: 'kg', supplier: '' };
}

/** Естественная единица фасовки для базовой единицы: г→кг, мл→л, шт→шт. */
export function naturalPackageUnit(base: Unit): Unit {
  switch (base) {
    case 'g':
      return 'kg';
    case 'ml':
      return 'l';
    default:
      return base;
  }
}

/** Собирает черновик из ингредиента для формы редактирования. */
export function draftFromIngredient(ingredient: IngredientView): IngredientDraft {
  return {
    name: ingredient.name,
    unit: ingredient.unit,
    // Ноль копеек показываем пустым полем: «0 ₽» в вводе мешает набирать цену.
    packPrice:
      ingredient.packPrice === 0
        ? ''
        : formatQuantity(ingredient.packPrice / 100).replace('.', ','),
    // Хранимый размер показан в его базовой единице; кондитер увидит «1000 г»
    // и волен переключить единицу фасовки на «кг» — значение не переписывается,
    // а пересчитывается в момент сохранения.
    packSize: formatQuantity(ingredient.packSize),
    packageUnit: baseUnitOf(ingredient.unit),
    supplier: ingredient.supplier ?? '',
  };
}

/** Ошибка формы: где и что не так. Поле адресуется экраном, текст — человеком. */
export interface IngredientDraftIssue {
  field: keyof IngredientDraft;
  message: string;
}

/** Разобранный черновик: цена за базовую единицу и ошибки полей. */
export interface IngredientDraftEvaluation {
  /** Копейки за фасовку; `null` — цена не распознана. */
  packPrice: number | null;
  /** Размер фасовки в единице `packageUnit`; `null` — не распознан. */
  packSize: number | null;
  /** Размер фасовки, приведённый к базовой единице ингредиента. */
  packSizeInBase: number | null;
  /** Копейки за базовую единицу: производное значение для подсказки. */
  baseUnitPrice: number;
  issues: IngredientDraftIssue[];
  /** Готово ли к сохранению: нет ошибок. */
  valid: boolean;
}

/**
 * Проверяет черновик без обращения к базе.
 *
 * Обязательно название; цена и фасовка либо пусты (фасовка по умолчанию — 1,
 * цена — 0), либо распознаются как числа. Размер фасовки должен быть больше
 * нуля: деление на ноль в цене за единицу недопустимо (§3).
 */
export function evaluateIngredientDraft(draft: IngredientDraft): IngredientDraftEvaluation {
  const issues: IngredientDraftIssue[] = [];

  if (draft.name.trim() === '') {
    issues.push({ field: 'name', message: 'Впишите название ингредиента.' });
  }

  const priceRaw = draft.packPrice.trim();
  let packPrice = 0;
  if (priceRaw !== '') {
    const parsed = parseAmountToKopecks(priceRaw);
    if (parsed === null) {
      issues.push({
        field: 'packPrice',
        message: 'Цена должна быть числом, например 250 или 250,50.',
      });
    } else if (parsed < 0) {
      issues.push({ field: 'packPrice', message: 'Цена не может быть отрицательной.' });
    } else {
      packPrice = parsed;
    }
  }

  const sizeRaw = draft.packSize.trim();
  let packSize: number | null = 1;
  let packSizeInBase: number | null = 1;
  if (sizeRaw === '') {
    issues.push({ field: 'packSize', message: 'Укажите размер фасовки, например 1.' });
    packSize = null;
    packSizeInBase = null;
  } else {
    const parsed = parseQuantityInput(sizeRaw);
    if (parsed === null) {
      issues.push({
        field: 'packSize',
        message: 'Размер фасовки должен быть числом, например 1 или 0,5.',
      });
      packSize = null;
      packSizeInBase = null;
    } else if (parsed <= 0) {
      issues.push({ field: 'packSize', message: 'Размер фасовки должен быть больше нуля.' });
      packSize = null;
      packSizeInBase = null;
    } else if (!areUnitsCompatible(draft.packageUnit, draft.unit)) {
      // Единица фасовки обязана относиться к той же величине, что базовая:
      // пересчёт кг в граммы возможен, кг в миллилитры — нет (§3).
      issues.push({
        field: 'packageUnit',
        message: `«${unitLabel(draft.packageUnit)}» не сочетается с базовой единицей «${unitLabel(
          draft.unit,
        )}».`,
      });
      packSize = parsed;
      packSizeInBase = null;
    } else {
      packSize = parsed;
      packSizeInBase = toBaseUnits(parsed, draft.packageUnit);
    }
  }

  // Себестоимость считается по цене за базовую единицу: делим цену фасовки
  // на размер, приведённый к базовой единице ингредиента.
  const baseUnitPrice = baseUnitPriceKopecks(packPrice, packSizeInBase ?? 0);

  return {
    packPrice: priceRaw === '' ? 0 : packPrice,
    packSize,
    packSizeInBase,
    baseUnitPrice,
    issues,
    valid: issues.length === 0,
  };
}

/** Собирает вход создания из черновика. `baseUnitPrice` считает репозиторий. */
export function toCreateIngredientInput(draft: IngredientDraft): CreateIngredientInput {
  const evaluation = evaluateIngredientDraft(draft);
  return {
    name: draft.name.trim(),
    unit: draft.unit,
    packPrice: evaluation.packPrice ?? 0,
    // В репозиторий уходит размер в базовой единице ингредиента: «1 кг» → 1000 г.
    packSize: evaluation.packSizeInBase ?? 1,
    supplier: draft.supplier.trim() === '' ? null : draft.supplier.trim(),
  };
}

/**
 * Собирает вход обновления: все поля передаются явно.
 *
 * Форма показывает полное состояние ингредиента, поэтому «отсутствующий ключ»
 * здесь не нужен: сохранение очищает убранные значения (`nullableText`
 * в схеме репозитория приводит пустую строку к `null`).
 */
export function toUpdateIngredientInput(draft: IngredientDraft): UpdateIngredientInput {
  return toCreateIngredientInput(draft);
}

/** Совпадают ли черновик и ингредиент: чтобы не сохранять без изменений. */
export function isSameIngredientDraft(draft: IngredientDraft, ingredient: IngredientView): boolean {
  const base = draftFromIngredient(ingredient);
  return (
    draft.name.trim() === base.name.trim() &&
    draft.unit === base.unit &&
    draft.packPrice.trim() === base.packPrice.trim() &&
    draft.packSize.trim() === base.packSize.trim() &&
    draft.packageUnit === base.packageUnit &&
    draft.supplier.trim() === base.supplier.trim()
  );
}
