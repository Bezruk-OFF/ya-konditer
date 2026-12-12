/**
 * Сообщения об ошибках экранов клиентов (этап 3).
 *
 * Ошибка репозитория превращается в понятную фразу: кондитеру важно знать,
 * что делать дальше («повторите чтение», «проверьте данные»), а не читать
 * код ошибки. Формулировки живут в одном месте, потому что список, карточка
 * и формы должны говорить об одном и том же одинаково.
 */

import { RepositoryError } from '@/data/repositories/types';

/** Поясняет ошибку чтения списка или карточки клиента. */
export function clientReadError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return 'Параметры поиска отклонены. Измените запрос и повторите.';
    case 'not_found':
      return 'Запись исчезла. Обновите список.';
    case 'conflict':
      return 'Данные изменились в другом месте. Обновите список.';
    case 'storage':
    default:
      return 'Локальная база не ответила. Повторите чтение.';
  }
}

/** Поясняет ошибку записи формы клиента. Введённые данные не теряются. */
export function clientWriteError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return error instanceof RepositoryError
        ? error.message
        : 'Проверьте введённые данные: значение не принято.';
    case 'not_found':
      return 'Клиент не найден. Вернитесь к списку и откройте карточку заново.';
    case 'conflict':
      return 'Запись изменилась. Обновите карточку и повторите сохранение.';
    case 'storage':
    default:
      return 'Не удалось сохранить. Введённые данные не потеряны — попробуйте ещё раз.';
  }
}
