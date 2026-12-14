/**
 * Черновик редактора рецепта изделия (этап 4, §7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Черновик — обычные данные: строки состава (ингредиент, количество, единица,
 * отход), выход рецепта, время труда, упаковка и заметка. Модель отделена от
 * компонента и умеет:
 *
 * - собираться из рецепта (`draftFromRecipe`);
 * - проверяться без React (`evaluateRecipeDraft`) — поля формы, строки состава
 *   и план записи;
 * - превращать правки во вход репозитория (`toCreateRecipeInput` /
 *   `toUpdateRecipeInput`) и во вход предпросмотра (`toRecipeCostInput`);
 * - сообщать о несовместимой единице строки **до** сохранения (§3): попытка
 *   записать `kg` к ингредиенту в `ml` — ошибка, а не молчаливое допущение.
 *
 * Деньги и себестоимость здесь не считаются: их считает домен
 * ([`cost.ts`](../../domain/cost.ts)) в репозитории, а форма показывает
 * готовые копейки через [`MoneyText`](../../ui/MoneyText.tsx). Количество
 * разбирается общим [`parseQuantityInput`](ingredientLabels.ts) — ввод строки
 * «понимается» одинаково в форме ингредиента и в строках рецепта.
 */

import type {
  CreateRecipeInput,
  RecipeCostInput,
  RecipeItemInput,
  RecipeView,
  UpdateRecipeInput,
} from '@/data/repositories/recipes';
import { parseAmountToKopecks } from '@/domain/money';
import { areUnitsCompatible } from '@/domain/units';
import type { Unit } from '@/domain/units';

import { formatQuantity, parseQuantityInput, unitLabel } from './ingredientLabels';

/** Счётчик локальных ключей строк. Ключ нужен React, а не базе. */
let itemKeySeq = 0;

/** Новый уникальный ключ строки состава для React-списка. */
export function newRecipeItemKey(): string {
  itemKeySeq += 1;
  return `recipe-item-${itemKeySeq}`;
}

/** Строка состава в черновике: все количественные поля — строки ввода. */
export interface RecipeItemDraft {
  /** Локальный ключ строки; в репозиторий не попадает. */
  key: string;
  ingredientId: string;
  /** Название ингредиента для показа; может не быть при выборе из поиска. */
  ingredientName: string;
  /** Базовая единица ингредиента: задаёт совместимые единицы строки. */
  ingredientUnit: Unit;
  /**
   * Копейки за базовую единицу ингредиента для живого предпросмотра.
   * `null` — цена неизвестна (ингредиент ещё не выбран).
   */
  baseUnitPrice: number | null;
  /** Количество в единице `unit`. */
  qty: string;
  unit: Unit;
  /** Отход в процентах `0..100`. */
  wastePct: string;
}

/** Черновик редактора рецепта. */
export interface RecipeDraft {
  name: string;
  /** Сколько единиц изделия даёт рецепт. */
  yieldQty: string;
  /** Единица выхода. */
  yieldUnit: Unit;
  /** Минуты труда на замес. */
  laborMinutes: string;
  /** Копейки упаковки на замес строкой; пусто — взять настройку по умолчанию. */
  packagingCost: string;
  note: string;
  items: RecipeItemDraft[];
}

/** Пустой черновик нового рецепта: выход `1 шт.`, строк пока нет. */
export function emptyRecipeDraft(): RecipeDraft {
  return {
    name: '',
    yieldQty: '1',
    yieldUnit: 'pcs',
    laborMinutes: '',
    packagingCost: '',
    note: '',
    items: [],
  };
}

/** Собирает черновик из рецепта для формы редактирования. */
export function draftFromRecipe(recipe: RecipeView): RecipeDraft {
  return {
    name: recipe.name ?? '',
    yieldQty: formatQuantity(recipe.yieldQty),
    yieldUnit: recipe.yieldUnit,
    laborMinutes: recipe.laborMinutes === 0 ? '' : String(recipe.laborMinutes),
    // `packagingCost === null` означает «взять настройку по умолчанию» —
    // показываем пустым полем, подсказка раскрывает подставленное значение.
    packagingCost:
      recipe.packagingCost === null || recipe.packagingCost === 0
        ? ''
        : formatQuantity(recipe.packagingCost / 100).replace('.', ','),
    note: recipe.note ?? '',
    items: recipe.items.map((item) => ({
      key: newRecipeItemKey(),
      ingredientId: item.ingredientId,
      ingredientName: item.ingredientName,
      ingredientUnit: item.ingredientUnit,
      // Снимок цены строки показывает «цену на момент сохранения»; на живом
      // предпросмотре редактора лучше показать текущую цену ингредиента.
      baseUnitPrice: item.priceSnapshot,
      qty: formatQuantity(item.qty),
      unit: item.unit,
      wastePct: item.wastePct === 0 ? '' : formatQuantity(item.wastePct),
    })),
  };
}

/** Ошибка строки состава: индекс строки и что не так. */
export interface RecipeItemIssue {
  /** Индекс строки в черновике. */
  index: number;
  field: keyof Omit<RecipeItemDraft, 'key'>;
  message: string;
}

/**
 * Ошибка формы: поле и что не так. Поле адресуется экраном, текст — человеком.
 * `items` — общая ошибка состава (например, «состав пуст»), а не отдельной строки.
 */
export interface RecipeDraftIssue {
  field: keyof RecipeDraft | 'items';
  message: string;
}

/** Разобранный черновик: план записи и ошибки полей. */
export interface RecipeDraftEvaluation {
  /** Значение выхода; `null` — не распознано. */
  yieldQty: number | null;
  /** Минуты труда; `null` — не распознаны. */
  laborMinutes: number | null;
  /** Копейки упаковки; `null` — пусто (взять настройку по умолчанию). */
  packagingCost: number | null;
  /** Строки, готовые к записи (совместимые единицы, положительное количество). */
  items: RecipeItemInput[];
  fieldIssues: RecipeDraftIssue[];
  /** Ошибки строк состава по индексам. */
  itemIssues: RecipeItemIssue[];
  /** Готово ли к сохранению: нет ошибок. */
  valid: boolean;
}

/**
 * Проверяет черновик без обращения к базе.
 *
 * Инварианты §5.2: минимум одна строка; `qty > 0`; единица строки совместима
 * по величине с базовой единицей ингредиента; `wastePct` в `0..100`;
 * `yieldQty > 0`; `laborMinutes ≥ 0`; `packagingCost ≥ 0` или отсутствует.
 */
export function evaluateRecipeDraft(draft: RecipeDraft): RecipeDraftEvaluation {
  const fieldIssues: RecipeDraftIssue[] = [];
  const itemIssues: RecipeItemIssue[] = [];

  const yieldRaw = draft.yieldQty.trim();
  let yieldQty: number | null = 1;
  if (yieldRaw === '') {
    fieldIssues.push({ field: 'yieldQty', message: 'Укажите, сколько единиц даёт рецепт.' });
    yieldQty = null;
  } else {
    const parsed = parseQuantityInput(yieldRaw);
    if (parsed === null) {
      fieldIssues.push({ field: 'yieldQty', message: 'Выход должен быть числом, например 12.' });
      yieldQty = null;
    } else if (parsed <= 0) {
      fieldIssues.push({ field: 'yieldQty', message: 'Выход должен быть больше нуля.' });
      yieldQty = null;
    } else {
      yieldQty = parsed;
    }
  }

  const laborRaw = draft.laborMinutes.trim();
  let laborMinutes: number | null = 0;
  if (laborRaw !== '') {
    const parsed = parseQuantityInput(laborRaw);
    if (parsed === null || !Number.isInteger(parsed)) {
      fieldIssues.push({
        field: 'laborMinutes',
        message: 'Время труда — целое число минут, например 45.',
      });
      laborMinutes = null;
    } else if (parsed < 0) {
      fieldIssues.push({
        field: 'laborMinutes',
        message: 'Время труда не может быть отрицательным.',
      });
      laborMinutes = null;
    } else {
      laborMinutes = parsed;
    }
  }

  const packagingRaw = draft.packagingCost.trim();
  let packagingCost: number | null = null;
  if (packagingRaw !== '') {
    const parsed = parseAmountToKopecks(packagingRaw);
    if (parsed === null) {
      fieldIssues.push({
        field: 'packagingCost',
        message: 'Стоимость упаковки должна быть числом, например 30 или 30,50.',
      });
    } else if (parsed < 0) {
      fieldIssues.push({
        field: 'packagingCost',
        message: 'Стоимость не может быть отрицательной.',
      });
    } else {
      packagingCost = parsed;
    }
  }

  const items: RecipeItemInput[] = [];
  draft.items.forEach((item, index) => {
    if (item.ingredientId === '') {
      itemIssues.push({ index, field: 'ingredientId', message: 'Выберите ингредиент.' });
      return;
    }

    let qtyOk = true;
    let qty = 0;
    const qtyRaw = item.qty.trim();
    if (qtyRaw === '') {
      itemIssues.push({ index, field: 'qty', message: 'Укажите количество.' });
      qtyOk = false;
    } else {
      const parsed = parseQuantityInput(qtyRaw);
      if (parsed === null) {
        itemIssues.push({ index, field: 'qty', message: 'Количество должно быть числом.' });
        qtyOk = false;
      } else if (parsed <= 0) {
        itemIssues.push({ index, field: 'qty', message: 'Количество должно быть больше нуля.' });
        qtyOk = false;
      } else {
        qty = parsed;
      }
    }

    if (!areUnitsCompatible(item.unit, item.ingredientUnit)) {
      itemIssues.push({
        index,
        field: 'unit',
        message: `«${unitLabel(item.unit)}» не сочетается с базовой единицей «${unitLabel(
          item.ingredientUnit,
        )}». Выберите единицу той же величины.`,
      });
      qtyOk = false;
    }

    let wastePct = 0;
    const wasteRaw = item.wastePct.trim();
    if (wasteRaw !== '') {
      const parsed = parseQuantityInput(wasteRaw);
      if (parsed === null) {
        itemIssues.push({ index, field: 'wastePct', message: 'Отход должен быть числом.' });
      } else if (parsed < 0 || parsed > 100) {
        itemIssues.push({ index, field: 'wastePct', message: 'Отход — от 0 до 100 %.' });
      } else {
        wastePct = parsed;
      }
    }

    if (qtyOk) items.push({ ingredientId: item.ingredientId, qty, unit: item.unit, wastePct });
  });

  if (draft.items.length === 0) {
    fieldIssues.push({ field: 'items', message: 'Добавьте хотя бы один ингредиент в состав.' });
  }

  return {
    yieldQty,
    laborMinutes,
    packagingCost,
    items,
    fieldIssues,
    itemIssues,
    valid: fieldIssues.length === 0 && itemIssues.length === 0,
  };
}

/** Вход записи рецепта из черновика; `items` — только пригодные строки. */
function toRecipeItems(evaluation: RecipeDraftEvaluation): RecipeItemInput[] {
  return evaluation.items;
}

/** Собирает вход создания рецепта из черновика. */
export function toCreateRecipeInput(productId: string, draft: RecipeDraft): CreateRecipeInput {
  const evaluation = evaluateRecipeDraft(draft);
  return {
    productId,
    name: draft.name.trim() === '' ? null : draft.name.trim(),
    yieldQty: evaluation.yieldQty ?? 1,
    yieldUnit: draft.yieldUnit,
    laborMinutes: evaluation.laborMinutes ?? 0,
    packagingCost: evaluation.packagingCost,
    note: draft.note.trim() === '' ? null : draft.note.trim(),
    items: toRecipeItems(evaluation),
  };
}

/** Собирает вход обновления рецепта: строки заменяют набор целиком. */
export function toUpdateRecipeInput(draft: RecipeDraft): UpdateRecipeInput {
  const evaluation = evaluateRecipeDraft(draft);
  return {
    name: draft.name.trim() === '' ? null : draft.name.trim(),
    yieldQty: evaluation.yieldQty ?? 1,
    yieldUnit: draft.yieldUnit,
    laborMinutes: evaluation.laborMinutes ?? 0,
    packagingCost: evaluation.packagingCost,
    note: draft.note.trim() === '' ? null : draft.note.trim(),
    items: toRecipeItems(evaluation),
  };
}

/** Собирает вход предпросмотра себестоимости без записи. */
export function toRecipeCostInput(draft: RecipeDraft): RecipeCostInput {
  const evaluation = evaluateRecipeDraft(draft);
  return {
    yieldQty: evaluation.yieldQty ?? 1,
    laborMinutes: evaluation.laborMinutes ?? 0,
    packagingCost: evaluation.packagingCost,
    items: toRecipeItems(evaluation),
  };
}

/** Есть ли в черновике хотя бы одна строка, пригодная для предпросмотра. */
export function hasPreviewableItems(evaluation: RecipeDraftEvaluation): boolean {
  return evaluation.items.length > 0;
}

/** Совпадают ли черновик и рецепт: чтобы не сохранять без изменений. */
export function isSameRecipeDraft(draft: RecipeDraft, recipe: RecipeView): boolean {
  const base = draftFromRecipe(recipe);
  const sameHeader =
    draft.name.trim() === base.name.trim() &&
    draft.yieldQty.trim() === base.yieldQty.trim() &&
    draft.yieldUnit === base.yieldUnit &&
    draft.laborMinutes.trim() === base.laborMinutes.trim() &&
    draft.packagingCost.trim() === base.packagingCost.trim() &&
    draft.note.trim() === base.note.trim();

  if (!sameHeader || draft.items.length !== base.items.length) return false;

  return draft.items.every((item, index) => {
    const other = base.items[index];
    if (other === undefined) return false;
    return (
      item.ingredientId === other.ingredientId &&
      item.qty.trim() === other.qty.trim() &&
      item.unit === other.unit &&
      item.wastePct.trim() === other.wastePct.trim()
    );
  });
}
