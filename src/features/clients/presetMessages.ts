/**
 * Подписи и сообщения экрана управления реестрами подсказок
 * (правка №6 EDIT-11, §7).
 *
 * Чистый модуль без React и без базы: превращает данные строки реестра
 * ([`PresetSuggestion`](../../data/repositories/presets.ts:34)) и ошибки
 * репозитория в человеческие формулировки. Русские склонения и тексты живут
 * здесь, а не в компонентах: подписи интерфейса принадлежат визуальному слою,
 * как и в [`catalogList.ts`](../catalog/catalogList.ts:1).
 *
 * Здесь НЕ считаются деньги, статусы и даты — только слова. Доменные модули
 * остаются единственным источником своих смыслов.
 */

import { RepositoryError } from '@/data/repositories/types';

import type { PresetKind } from './keys';

/** Заголовок секции реестра для человека. */
export function presetKindTitle(kind: PresetKind): string {
  return kind === 'reason' ? 'Поводы заказа' : 'Названия дат';
}

/** Короткая подпись вида реестра — для кнопок-переключателей и подсказок. */
export function presetKindShortLabel(kind: PresetKind): string {
  return kind === 'reason' ? 'Поводы' : 'Названия дат';
}

/** Пояснение, что наполняет реестр и как он используется. */
export function presetKindDescription(kind: PresetKind): string {
  return kind === 'reason'
    ? 'Поводы появляются подсказками при оформлении заказа. Здесь их можно добавить, переименовать или убрать; сохранённые заказы не меняются.'
    : 'Названия дат появляются подсказками в форме клиента. Здесь их можно добавить, переименовать или убрать; сохранённые клиенты не меняются.';
}

/** Подпись поля создания варианта. */
export function presetCreateLabel(kind: PresetKind): string {
  return kind === 'reason' ? 'Новый повод' : 'Новое название даты';
}

/** Пример-подсказка в поле создания. */
export function presetCreatePlaceholder(kind: PresetKind): string {
  return kind === 'reason' ? 'Например, день рождения' : 'Например, День рождения';
}

/** Заголовок пустого состояния реестра. */
export function presetEmptyTitle(kind: PresetKind): string {
  return kind === 'reason' ? 'Поводов пока нет' : 'Названий дат пока нет';
}

/** Пояснение пустого состояния: что сделать, чтобы список наполнился. */
export function presetEmptyDescription(kind: PresetKind): string {
  return kind === 'reason'
    ? 'Добавьте частый повод кнопкой ниже — он появится подсказкой при оформлении заказов. Список наполняется и сам, когда вы сохраняете заказы с указанным поводом.'
    : 'Добавьте название кнопкой ниже — оно появится подсказкой в форме клиента. Список наполняется и сам, когда вы сохраняете клиентов со значимыми датами.';
}

/** Подпись варианта, чей текст пуст (пограничный случай данных). */
export const PRESET_UNTITLED_LABEL = 'Без названия';

/** Подпись состояния архивной строки. */
export const PRESET_ARCHIVED_LABEL = 'В архиве';

/**
 * Русское склонение слова «раз» по числу использований.
 * `usageCount <= 0` читается как «ещё не использовался».
 */
export function presetUsageLabel(usageCount: number): string {
  const count = Math.trunc(usageCount);
  if (count <= 0) return 'ещё не использовался';

  const abs = Math.abs(count);
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  const word =
    mod100 >= 11 && mod100 <= 14
      ? 'раз'
      : mod10 === 1
        ? 'раз'
        : mod10 >= 2 && mod10 <= 4
          ? 'раза'
          : 'раз';

  return `использован ${count} ${word}`;
}

/**
 * Поясняет ошибку чтения реестра понятной фразой.
 *
 * Формулировки повторяют смысл [`catalogReadError()`](../catalog/catalogMessages.ts:13):
 * кондитеру важно знать следующий шаг, а не код ошибки.
 */
export function presetReadError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'not_found':
      return 'Записи реестра не найдены. Обновите список.';
    case 'validation':
      return 'Список отклонён базой. Попробуйте ещё раз.';
    case 'conflict':
      return 'Данные изменились в другом месте. Обновите список.';
    case 'storage':
    default:
      return 'Локальная база не ответила. Повторите чтение.';
  }
}

/** Поясняет ошибку записи варианта. Введённый текст не теряется. */
export function presetWriteError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return error instanceof RepositoryError
        ? error.message
        : 'Проверьте введённый текст: значение не принято.';
    case 'not_found':
      return 'Подсказка не найдена. Обновите список и попробуйте снова.';
    case 'conflict':
      return 'Записи изменились. Обновите список и повторите.';
    case 'storage':
    default:
      return 'Не удалось сохранить. Введённый текст не потерян — попробуйте ещё раз.';
  }
}
