/**
 * Черновик формы изделия каталога (этап 3, §7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Черновик — обычные данные: название, категория, цена строкой, описание и
 * путь/ссылка на фото. Модель отделена от компонента и умеет:
 *
 * - собираться из изделия (`draftFromProduct`);
 * - проверяться без React (`evaluateProductDraft`) — поля формы и план записи;
 * - превращать правки в вход репозитория (`toCreateInput` / `toUpdateInput`).
 *
 * Цена вводится строкой и разбирается доменным [`parseAmountToKopecks`](../../domain/money.ts:62):
 * форма не считает деньги сама, а лишь показывает копейки через `MoneyText`.
 * Пустая цена — это «0 копеек»: изделие может появиться в каталоге до того,
 * как кондитер определит цену.
 */

import type {
  CreateProductInput,
  ProductView,
  UpdateProductInput,
} from '@/data/repositories/products';
import { formatKopecks, parseAmountToKopecks } from '@/domain/money';

/** Черновик формы изделия. */
export interface ProductDraft {
  name: string;
  category: string;
  /** Цена как её набрал кондитер: «1 250», «1250,50», пусто. */
  price: string;
  description: string;
  /** Путь к файлу или ссылка; пустая строка — фото нет. */
  photoUri: string;
}

/** Пустой черновик нового изделия. */
export function emptyProductDraft(): ProductDraft {
  return { name: '', category: '', price: '', description: '', photoUri: '' };
}

/** Собирает черновик из изделия для формы редактирования. */
export function draftFromProduct(product: ProductView): ProductDraft {
  return {
    name: product.name,
    category: product.category ?? '',
    // Ноль копеек показываем пустым полем: «0 ₽» в вводе мешает набирать цену.
    price: product.basePrice === 0 ? '' : formatKopecks(product.basePrice, { withSymbol: false }),
    description: product.description ?? '',
    photoUri: product.photoUri ?? '',
  };
}

/** Ошибка формы: где и что не так. Поле адресуется экраном, текст — человеком. */
export interface ProductDraftIssue {
  field: keyof ProductDraft;
  message: string;
}

/** Разобранный черновик: цена в копейках и ошибки полей. */
export interface ProductDraftEvaluation {
  /** Копейки; `null` — цена не распознана, тогда есть ошибка поля. */
  basePrice: number | null;
  issues: ProductDraftIssue[];
  /** Готово ли к сохранению: нет ошибок. */
  valid: boolean;
}

/**
 * Проверяет черновик без обращения к базе.
 *
 * Обязательно только название: категория, описание и фото необязательны (§7).
 * Цена либо пустая (0 копеек), либо распознаётся доменным разбором как
 * неотрицательное число.
 */
export function evaluateProductDraft(draft: ProductDraft): ProductDraftEvaluation {
  const issues: ProductDraftIssue[] = [];
  const name = draft.name.trim();
  if (name === '') {
    issues.push({ field: 'name', message: 'Напишите название изделия.' });
  }

  const priceRaw = draft.price.trim();
  let basePrice = 0;
  if (priceRaw !== '') {
    const parsed = parseAmountToKopecks(priceRaw);
    if (parsed === null) {
      issues.push({
        field: 'price',
        message: 'Цена должна быть числом, например 1250 или 1250,50.',
      });
    } else if (parsed < 0) {
      issues.push({ field: 'price', message: 'Цена не может быть отрицательной.' });
    } else {
      basePrice = parsed;
    }
  }

  return {
    basePrice: priceRaw === '' ? 0 : basePrice,
    issues,
    valid: issues.length === 0,
  };
}

/** Собирает вход создания из черновика. */
export function toCreateInput(draft: ProductDraft): CreateProductInput {
  const evaluation = evaluateProductDraft(draft);
  return {
    name: draft.name.trim(),
    basePrice: evaluation.basePrice ?? 0,
    category: draft.category.trim() === '' ? null : draft.category.trim(),
    photoUri: draft.photoUri.trim() === '' ? null : draft.photoUri.trim(),
    description: draft.description.trim() === '' ? null : draft.description.trim(),
  };
}

/**
 * Собирает вход обновления: все поля передаются явно.
 *
 * Форма показывает полное состояние изделия, поэтому «отсутствующий ключ» здесь
 * не нужен: сохранение очищает убранные значения в `NULL` (`nullableText`
 * в схемах репозитория приводит пустую строку к `null`).
 */
export function toUpdateInput(draft: ProductDraft): UpdateProductInput {
  const input = toCreateInput(draft);
  return {
    name: input.name,
    basePrice: input.basePrice ?? 0,
    category: input.category,
    photoUri: input.photoUri,
    description: input.description,
  };
}

/**
 * Сериализует черновик для локального хранилища.
 *
 * Форма черновика проста, поэтому хранится как есть — без версий и миграций:
 * разбор терпим к отсутствующим полям и мусору, а лишние ключи игнорируются.
 */
export function serializeProductDraft(draft: ProductDraft): string {
  return JSON.stringify({
    name: draft.name,
    category: draft.category,
    price: draft.price,
    description: draft.description,
    photoUri: draft.photoUri,
  });
}

/** Разбирает сохранённый черновик; битое значение не роняет форму. */
export function parseProductDraft(raw: string): ProductDraft | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const read = (key: keyof ProductDraft): string =>
      typeof value[key] === 'string' ? (value[key] as string) : '';
    return {
      name: read('name'),
      category: read('category'),
      price: read('price'),
      description: read('description'),
      photoUri: read('photoUri'),
    };
  } catch {
    return null;
  }
}

/** Совпадают ли черновик и изделие: чтобы не сохранять без изменений. */
export function isSameProductDraft(draft: ProductDraft, product: ProductView): boolean {
  const base = draftFromProduct(product);
  return (
    draft.name.trim() === base.name.trim() &&
    draft.category.trim() === base.category.trim() &&
    draft.price.trim() === base.price.trim() &&
    draft.description.trim() === base.description.trim() &&
    draft.photoUri.trim() === base.photoUri.trim()
  );
}
