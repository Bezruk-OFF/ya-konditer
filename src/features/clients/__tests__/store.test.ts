/**
 * Тесты клиентского кэша (§2–§5 `plans/STAGE-3-CLIENTS.md`).
 *
 * Стенд — настоящий SQLite (`node:sqlite`): проверяются именно те запросы,
 * которые порождают репозитории. Стор React-независим, поэтому поведение
 * перечитываний после сохранения проверяется без устройства.
 *
 * Ключевой сценарий — граница «правка формы → запись → чтение кэша» (дефект F):
 * телефон строки списка берётся из `clients|options`, поэтому после сохранения
 * клиента `refreshClient` обязан перечитать и его, иначе правка телефона была бы
 * видна только после перезапуска.
 */

import { createTestContext } from '@/data/__tests__/support/node-sqlite';
import type { TestContext } from '@/data/__tests__/support/node-sqlite';

import { CLIENTS_SIGNIFICANT_DATES_KEY, clientsPresetRowsKey } from '../keys';
import type { ClientsService } from '../service';
import { createClientsStore } from '../store';

/** Собирает клиентский сервис и кэш над репозиториями тестового стенда. */
function makeStore(ctx: TestContext) {
  const service: ClientsService = {
    clients: ctx.clients,
    addresses: ctx.addresses,
    presets: ctx.presets,
    orders: ctx.orders,
    // Напоминания в этом сценарии не нужны: сервис берётся заглушкой.
    reminders: {
      requestPermission: async () => false,
      ensureSavedDate: async () => {},
      removeDate: async () => {},
      reconcileAll: async () => {},
    },
  };

  return { api: createClientsStore(service), service };
}

describe('клиентский кэш: обновление телефона в списке', () => {
  it('refreshClient перечитывает options, поэтому телефон строки обновляется сразу (дефект F)', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 000-00-00' });
      await api.loadList();
      await api.loadOptions();
      expect(api.getState().options).toEqual([client]);

      // Пользователь правит телефон в форме и сохраняет клиента.
      const phones = await ctx.clients.listPhones(client.id);
      await ctx.clients.updatePhone(client.id, phones[0]!.id, { phone: '+7 913 111-11-11' });
      await api.refreshClient(client.id);

      // Без перечитывания options здесь остался бы старый телефон до перезапуска.
      expect(api.getState().options).toEqual([
        { id: client.id, name: 'Мария', phone: '+7 913 111-11-11' },
      ]);
    } finally {
      ctx.close();
    }
  });

  it('refreshList тоже обновляет телефоны списка', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const client = await ctx.clients.create({ name: 'Мария', phone: '+7 913 000-00-00' });
      await api.loadOptions();

      const phones = await ctx.clients.listPhones(client.id);
      await ctx.clients.updatePhone(client.id, phones[0]!.id, { phone: '+7 913 222-22-22' });
      await api.refreshList();

      expect(api.getState().options).toEqual([
        { id: client.id, name: 'Мария', phone: '+7 913 222-22-22' },
      ]);
    } finally {
      ctx.close();
    }
  });
});

/**
 * Инвалидация значимых дат (этап 3.1, решение №12).
 *
 * Значимые даты не зависят от заказов, поэтому читаются отдельным ключом
 * `clients|significant-dates` и перечитываются после мутаций даты и правки
 * формы клиента — через `refreshClient`/`refreshList`, а не через
 * `invalidateFromOrders`.
 */
describe('клиентский кэш: значимые даты', () => {
  it('loadSignificantDates кладёт набор и помечает ключ готовым', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const client = await ctx.clients.create({ name: 'Мария' });
      await ctx.clients.addSignificantDate(client.id, {
        title: 'День рождения',
        date: '1990-06-01',
        isAnnual: true,
      });

      await api.loadSignificantDates();

      const entries = api.getState().significantDates;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        clientId: client.id,
        clientName: 'Мария',
        title: 'День рождения',
        date: '1990-06-01',
        isAnnual: true,
      });
      expect(api.getState().queries[CLIENTS_SIGNIFICANT_DATES_KEY]?.status).toBe('ready');
    } finally {
      ctx.close();
    }
  });

  it('повторный вызов без force не перечитывает набор (дедупликация по ключу)', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      await api.loadSignificantDates();
      const spy = jest.spyOn(ctx.clients, 'listAllSignificantDates');

      await api.loadSignificantDates();

      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    } finally {
      ctx.close();
    }
  });

  it('refreshClient перечитывает значимые даты (мутация даты и правка формы)', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const client = await ctx.clients.create({ name: 'Мария' });
      const created = await ctx.clients.addSignificantDate(client.id, {
        title: 'День рождения',
        date: '1990-06-01',
        isAnnual: true,
      });
      await api.loadSignificantDates();
      expect(api.getState().significantDates).toHaveLength(1);

      // Удаляем дату и публикуем изменение через refreshClient.
      await ctx.clients.removeSignificantDate(client.id, created.id);
      await api.refreshClient(client.id);

      expect(api.getState().significantDates).toEqual([]);
    } finally {
      ctx.close();
    }
  });

  it('refreshList тоже перечитывает значимые даты', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const client = await ctx.clients.create({ name: 'Мария' });
      await ctx.clients.addSignificantDate(client.id, {
        title: 'Годовщина',
        date: '2015-06-01',
        isAnnual: true,
      });

      const spy = jest.spyOn(ctx.clients, 'listAllSignificantDates');
      await api.refreshList();

      expect(spy).toHaveBeenCalledTimes(1);
      expect(api.getState().significantDates).toHaveLength(1);
      spy.mockRestore();
    } finally {
      ctx.close();
    }
  });
});

/**
 * Управление реестрами подсказок (правка №6 EDIT-11, §7.4).
 *
 * Проверяется связка «мутация реестра → инвалидация и перечитывание подсказок»:
 * имя/наличие варианта входит и в подсказки мастера/формы, и в строки экрана
 * управления, поэтому после rename/archive/create обе выборки обновляются.
 */
describe('клиентский кэш: управление реестрами подсказок', () => {
  it('loadPresetRows читает строки с архивными и кладёт по ключу вида', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const active = await ctx.presets.saveReason('Активный');
      const archived = await ctx.presets.saveReason('Архивный');
      await ctx.presets.removeReason(archived.id);

      await api.loadPresetRows('reason');

      const rows = api.getState().presetRows.reason ?? [];
      expect(rows.map((row) => row.id).sort()).toEqual([active.id, archived.id].sort());
      expect(rows.find((row) => row.id === archived.id)?.archived).toBe(true);
      expect(api.getState().queries[clientsPresetRowsKey('reason')]?.status).toBe('ready');
    } finally {
      ctx.close();
    }
  });

  it('renamePreset после слияния обновляет подсказки и строки реестра', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      await ctx.presets.saveReason('Юбилей');
      const target = await ctx.presets.saveReason('Годовщина');

      // Прогреваем подсказки и строки, чтобы проверить именно обновление.
      await api.loadReasonSuggestions();
      await api.loadPresetRows('reason');

      const result = await api.renamePreset('reason', target.id, 'Юбилей');

      expect(result.merged).toBe(true);
      const suggestions = api.getState().reasonSuggestions;
      expect(suggestions.map((row) => row.id)).toEqual([target.id]);
      expect(suggestions[0]?.usageCount).toBe(2);
      expect(
        (api.getState().presetRows.reason ?? []).find((row) => row.id === target.id)?.usageCount,
      ).toBe(2);
    } finally {
      ctx.close();
    }
  });

  it('archivePreset убирает вариант из подсказок, но оставляет в строках реестра', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const preset = await ctx.presets.saveReason('Выписка');
      await api.loadReasonSuggestions();
      await api.loadPresetRows('reason');

      await api.archivePreset('reason', preset.id);

      expect(api.getState().reasonSuggestions).toEqual([]);
      const rows = api.getState().presetRows.reason ?? [];
      expect(rows.find((row) => row.id === preset.id)?.archived).toBe(true);
    } finally {
      ctx.close();
    }
  });

  it('createPreset добавляет вариант в подсказки и идемпотентно поднимает существующий', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const first = await api.createPreset('date-title', 'День рождения');
      const second = await api.createPreset('date-title', '  ДЕНЬ  РОЖДЕНИЯ ');

      expect(second?.id).toBe(first?.id);
      const titles = api.getState().dateTitles;
      expect(titles).toHaveLength(1);
      expect(titles[0]?.usageCount).toBe(2);
    } finally {
      ctx.close();
    }
  });

  it('ошибка записи не меняет кэш (not_found при переименовании неизвестного id)', async () => {
    const ctx = createTestContext();
    try {
      const { api } = makeStore(ctx);

      const preset = await ctx.presets.saveReason('Повод');
      await api.loadReasonSuggestions();
      const before = api.getState().reasonSuggestions;

      await expect(api.renamePreset('reason', 'нет-такого', 'Другое')).rejects.toMatchObject({
        code: 'not_found',
      });

      // Кэш не изменился: подсказки те же (перечитывание не выполнялось).
      expect(api.getState().reasonSuggestions).toEqual(before);
      expect(api.getState().reasonSuggestions[0]?.id).toBe(preset.id);
    } finally {
      ctx.close();
    }
  });
});
