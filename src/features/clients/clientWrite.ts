/**
 * Применение плана записи клиента к репозиториям (этап 3, §3–§5).
 *
 * [`planClientWrite`](clientDraft.ts) описывает, что изменилось, но ничего не
 * пишет: он чистый. Этот модуль выполняет план по шагам и в правильном порядке,
 * потому что только здесь видно связи между сущностями:
 *
 * - телефон с признаком «предпочтительный» переключается последним, чтобы
 *   инвариант «ровно один предпочтительный» не мигнул на промежуточном шаге;
 * - удаление значимой даты сначала отменяет её уведомления (решение №10) —
 *   это делает [`reminders.removeDate`](notificationService.ts), а не форма;
 * - добавленная или изменённая дата с напоминанием проходит через
 *   [`reminders.ensureSavedDate`](notificationService.ts): старые уведомления
 *   отменяются, нужное планируется, идентификаторы записываются в строку даты.
 *
 * Модуль работает с репозиториями через [`ClientsService`](service.ts) и не
 * знает ни о React, ни о роутере.
 */

import type { ClientsService } from './service';
import type { ClientWritePlan } from './clientDraft';

/** Итог записи: ID клиента (нового или существующего) и предупреждения. */
export interface ClientWriteResult {
  id: string;
  /**
   * Предупреждения шага напоминаний: отказ в разрешении ОС не должен валить
   * сохранение клиента — дата сохраняется, уведомление просто не планируется.
   */
  warnings: string[];
}

/** Ставит признак «предпочтительный» на выбранную строку. */
async function applyPreferredPhone(
  service: ClientsService,
  clientId: string,
  plan: ClientWritePlan,
): Promise<void> {
  const target = plan.phones.add.find((row) => row.isPreferred === true);
  if (target === undefined) return;

  const phones = await service.clients.listPhones(clientId);
  const preferred = phones.find((row) => row.phone === target.phone && row.isPreferred === false);
  if (preferred === undefined) return;

  await service.clients.updatePhone(clientId, preferred.id, { isPreferred: true });
}

/**
 * Выполняет план записи.
 *
 * `clientId === null` — создание: сначала сам клиент, затем контакты и даты.
 * Иначе — обновление с удалением, изменением и добавлением по порядку.
 */
export async function applyClientPlan(
  service: ClientsService,
  clientId: string | null,
  plan: ClientWritePlan,
): Promise<ClientWriteResult> {
  const warnings: string[] = [];

  const id =
    clientId === null
      ? (await service.clients.create({ name: plan.client.name ?? '' })).id
      : clientId;

  if (clientId === null) {
    // Тип и заметка задаются отдельным обновлением: `create()` из §2 — быстрый
    // путь «имя и телефон», расширенные поля пишет полная форма.
    await service.clients.update(id, {
      customerType: plan.client.customerType,
      note: plan.client.note ?? null,
    });
  } else {
    await service.clients.update(id, plan.client);
  }

  // Удаления идут первыми: иначе на шаге переключения предпочтительного
  // телефона временно оказались бы и удаляемые, и добавляемые строки.
  for (const phoneId of plan.phones.remove) await service.clients.removePhone(id, phoneId);
  for (const socialId of plan.socials.remove) await service.clients.removeSocial(id, socialId);
  for (const dateId of plan.dates.remove) {
    try {
      await service.reminders.removeDate(id, dateId);
    } catch {
      // Даже если уведомление не отменилось, запись обязана уйти.
      await service.clients.removeSignificantDate(id, dateId);
    }
  }

  for (const { id: phoneId, input } of plan.phones.update) {
    await service.clients.updatePhone(id, phoneId, input);
  }
  for (const input of plan.phones.add) {
    await service.clients.addPhone(id, { phone: input.phone, isPreferred: false });
  }

  for (const { id: socialId, input } of plan.socials.update) {
    await service.clients.updateSocial(id, socialId, input);
  }
  for (const input of plan.socials.add) {
    await service.clients.addSocial(id, { platform: input.platform, url: input.url ?? null });
  }

  for (const { id: dateId, input } of plan.dates.update) {
    await service.clients.updateSignificantDate(id, dateId, input);
    if (input.reminderEnabled === true) {
      warnings.push(...(await ensureReminder(service, id, dateId, plan.client.name ?? '')));
    }
  }

  for (const input of plan.dates.add) {
    const created = await service.clients.addSignificantDate(id, input);
    if (input.reminderEnabled === true) {
      warnings.push(...(await ensureReminder(service, id, created.id, plan.client.name ?? '')));
    }
  }

  await applyPreferredPhone(service, id, plan);

  return { id, warnings };
}

/** Планирует напоминание, превращая отказ ОС в предупреждение, а не в падение. */
async function ensureReminder(
  service: ClientsService,
  clientId: string,
  dateId: string,
  clientName: string,
): Promise<string[]> {
  try {
    await service.reminders.ensureSavedDate(clientId, dateId, clientName);
    return [];
  } catch {
    return ['Дата сохранена, но напоминание не удалось поставить. Проверьте разрешение.'];
  }
}
