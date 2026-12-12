/**
 * Сообщения об ошибках экранов каталога (этап 3, §7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Ошибка репозитория превращается в понятную фразу: кондитеру важно знать, что
 * делать дальше («повторите чтение», «проверьте данные»), а не читать код
 * ошибки. Формулировки живут в одном месте, потому что список и форма должны
 * говорить об одном и том же одинаково.
 */

import { RepositoryError } from '@/data/repositories/types';

/** Поясняет ошибку чтения списка каталога или изделия. */
export function catalogReadError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return 'Условия отбора отклонены. Измените фильтр или поиск и повторите.';
    case 'not_found':
      return 'Запись исчезла. Обновите список каталога.';
    case 'conflict':
      return 'Данные изменились в другом месте. Обновите список.';
    case 'storage':
    default:
      return 'Локальная база не ответила. Повторите чтение.';
  }
}

/** Поясняет ошибку записи изделия. Введённые данные не теряются. */
export function catalogWriteError(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return error instanceof RepositoryError
        ? error.message
        : 'Проверьте введённые данные: значение не принято.';
    case 'not_found':
      return 'Изделие не найдено. Вернитесь к списку и откройте его заново.';
    case 'conflict':
      return 'Запись изменилась. Обновите изделие и повторите сохранение.';
    case 'storage':
    default:
      return 'Не удалось сохранить. Введённые данные не потеряны — попробуйте ещё раз.';
  }
}
