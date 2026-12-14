/**
 * Сообщения об ошибках экранов ингредиентов и рецептов (этап 4, §7 плана).
 *
 * Ошибка репозитория превращается в понятную фразу: кондитеру важно знать, что
 * делать дальше («повторите чтение», «проверьте данные»), а не читать код
 * ошибки. Формулировки живут в одном месте, потому что справочник, редактор
 * рецепта и диалог смены цены должны говорить об одном и том же одинаково.
 */

import { RepositoryError } from '@/data/repositories/types';

/** Поясняет ошибку чтения справочника ингредиентов или рецепта. */
export function recipesReadError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return 'Условия отбора отклонены. Измените фильтр или поиск и повторите.';
    case 'not_found':
      return 'Запись исчезла. Обновите список и повторите.';
    case 'conflict':
      return 'Данные изменились в другом месте. Обновите список.';
    case 'storage':
    default:
      return 'Локальная база не ответила. Повторите чтение.';
  }
}

/** Поясняет ошибку записи ингредиента или рецепта. Введённые данные не теряются. */
export function recipesWriteError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return error instanceof RepositoryError
        ? error.message
        : 'Проверьте введённые данные: значение не принято.';
    case 'not_found':
      return 'Запись не найдена. Вернитесь к списку и откройте её заново.';
    case 'conflict':
      return 'У изделия уже есть активный рецепт. Обновите данные и повторите.';
    case 'storage':
    default:
      return 'Не удалось сохранить. Введённые данные не потеряны — попробуйте ещё раз.';
  }
}

/**
 * Поясняет ошибку смены цены ингредиента.
 *
 * Отдельная формулировка нужна потому, что эта запись пересчитывает снимки
 * строк рецептов в одной транзакции: важно подчеркнуть, что отмена оставляет
 * прежнюю цену, а заказы не меняются (§7.1, §9).
 */
export function recipesPriceChangeError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return error instanceof RepositoryError
        ? error.message
        : 'Проверьте цену и размер фасовки: значение не принято.';
    case 'not_found':
      return 'Ингредиент не найден. Обновите справочник и повторите.';
    case 'storage':
    default:
      return 'Не удалось изменить цену. Снимки заказов не тронуты — попробуйте ещё раз.';
  }
}
