/**
 * Тесты гейта показа подсказок и автосбора пресетов (правка №6 EDIT-11, §5–§6).
 *
 * Проверяются две единые точки:
 *
 * - `useReasonSuggestions`/`useDateTitleSuggestions` при выключенном ключе
 *   показа возвращают пустой набор (чипы скрываются, свободный ввод остаётся);
 * - `useAutoCollectReasonPreset`/`useAutoCollectDateTitlePreset` при выключенном
 *   ключе не пишут в реестр (вариант C): подсказки не копятся «вслепую».
 *
 * Стенд повторяет `useCalendarSignificantDates.test.ts`: локальный jsdom,
 * мок-сервис и мок точки композиции, без устройства и нативной базы.
 */

import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import type { PresetSuggestion } from '@/data/repositories/presets';

import {
  useAutoCollectDateTitlePreset,
  useAutoCollectReasonPreset,
  useDateTitleSuggestions,
  useReasonSuggestions,
} from '../hooks';
import type { ClientsService } from '../service';
import { createClientsStore } from '../store';
import type { ClientsStoreApi } from '../store';

/** Значения ключей показа, которыми управляют тесты (дефолт — включено). */
const settingsValues: Record<string, boolean> = {
  reason_suggestions_enabled: true,
  date_title_suggestions_enabled: true,
};

// `clients/hooks.ts` тянет слой заказов (там `expo-sqlite`), которого нет
// в Node: подменяем `useToday` фиксированным днём, а `useSetting` — картой.
jest.mock('@/features/orders/hooks', () => ({
  __esModule: true,
  useToday: () => '2026-12-05',
  useSetting: (key: string) => settingsValues[key] ?? true,
}));

let mockStore: ClientsStoreApi | undefined;
let mockService: ClientsService | undefined;

jest.mock('../CompositionProvider', () => ({
  __esModule: true,
  useClientsStore: () => {
    if (mockStore === undefined) throw new Error('mock store не установлен');
    return mockStore;
  },
  useClientsService: () => {
    if (mockService === undefined) throw new Error('mock service не установлен');
    return mockService;
  },
}));

/** Подсказка реестра-заглушка. */
function preset(id: string, text: string): PresetSuggestion {
  return { id, text, normalized: text, usageCount: 1, lastUsedAt: null, archived: false };
}

/**
 * Собирает клиентский сервис-заглушку с моками реестра.
 *
 * `listReasons`/`listDateTitles` возвращают переданные наборы: хуки подсказок
 * читают список при монтировании, поэтому заполненность кэша задаётся именно
 * ответом сервиса, а не предустановкой состояния.
 */
function makeService(reasons: PresetSuggestion[] = [], dateTitles: PresetSuggestion[] = []) {
  const saveReason = jest.fn().mockResolvedValue(preset('r1', 'Повод'));
  const saveDateTitle = jest.fn().mockResolvedValue(preset('d1', 'День рождения'));
  const listReasons = jest.fn().mockResolvedValue(reasons);
  const listDateTitles = jest.fn().mockResolvedValue(dateTitles);

  const service = {
    clients: {},
    orders: {},
    addresses: {},
    reminders: {},
    presets: { saveReason, saveDateTitle, listReasons, listDateTitles },
  } as unknown as ClientsService;

  return { service, saveReason, saveDateTitle };
}

/** Рендерит компонент-обёртку в изоляции и дожидается эффектов. */
async function render<T>(renderHook: () => T): Promise<{ current: () => T; unmount: () => void }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  const holder: { value: T | null } = { value: null };
  function TestComponent() {
    holder.value = renderHook();
    return null;
  }

  await act(async () => {
    root.render(createElement(TestComponent));
  });

  return {
    current: () => {
      if (holder.value === null) throw new Error('хук ещё не отрендерен');
      return holder.value;
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe('гейт показа подсказок (EDIT-11 §6)', () => {
  beforeAll(() => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    Object.assign(globalThis as Record<string, unknown>, {
      window: dom.window,
      document: dom.window.document,
      navigator: dom.window.navigator,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  });

  beforeEach(() => {
    settingsValues.reason_suggestions_enabled = true;
    settingsValues.date_title_suggestions_enabled = true;
  });

  it('при включённых ключах отдаёт заполненные наборы', async () => {
    const seeded = [preset('r1', 'Повод')];
    const seededTitles = [preset('d1', 'День рождения')];
    const { service } = makeService(seeded, seededTitles);
    mockStore = createClientsStore(service);
    mockService = service;

    const reasons = await render(() => useReasonSuggestions());
    const dates = await render(() => useDateTitleSuggestions());

    expect(reasons.current()).toEqual(seeded);
    expect(dates.current()).toEqual(seededTitles);

    reasons.unmount();
    dates.unmount();
  });

  it('при выключенном ключе возвращает пустой набор, не скрывая данные кэша', async () => {
    settingsValues.reason_suggestions_enabled = false;
    settingsValues.date_title_suggestions_enabled = false;

    const seeded = [preset('r1', 'Повод')];
    const { service } = makeService(seeded, [preset('d1', 'День рождения')]);
    const store = createClientsStore(service);
    mockStore = store;
    mockService = service;

    const reasons = await render(() => useReasonSuggestions());
    const dates = await render(() => useDateTitleSuggestions());

    expect(reasons.current()).toEqual([]);
    expect(dates.current()).toEqual([]);
    // Кэш не тронут: гейт — только на выдаче хука.
    expect(store.getState().reasonSuggestions).toEqual(seeded);

    reasons.unmount();
    dates.unmount();
  });
});

describe('автосбор под настройкой показа (EDIT-11 §5, вариант C)', () => {
  beforeAll(() => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    Object.assign(globalThis as Record<string, unknown>, {
      window: dom.window,
      document: dom.window.document,
      navigator: dom.window.navigator,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  });

  beforeEach(() => {
    settingsValues.reason_suggestions_enabled = true;
    settingsValues.date_title_suggestions_enabled = true;
  });

  it('при включённых ключах автосбор пишет в реестр', async () => {
    const { service, saveReason, saveDateTitle } = makeService();
    mockStore = createClientsStore(service);
    mockService = service;

    const reason = await render(() => useAutoCollectReasonPreset());
    const date = await render(() => useAutoCollectDateTitlePreset());

    await act(async () => {
      await reason.current()('День рождения');
      await date.current()('Годовщина');
    });

    expect(saveReason).toHaveBeenCalledWith('День рождения');
    expect(saveDateTitle).toHaveBeenCalledWith('Годовщина');

    reason.unmount();
    date.unmount();
  });

  it('при выключенных ключах автосбор не пишет и не перечитывает список', async () => {
    settingsValues.reason_suggestions_enabled = false;
    settingsValues.date_title_suggestions_enabled = false;

    const { service, saveReason, saveDateTitle } = makeService();
    mockStore = createClientsStore(service);
    mockService = service;

    const reason = await render(() => useAutoCollectReasonPreset());
    const date = await render(() => useAutoCollectDateTitlePreset());

    await act(async () => {
      await reason.current()('День рождения');
      await date.current()('Годовщина');
    });

    expect(saveReason).not.toHaveBeenCalled();
    expect(saveDateTitle).not.toHaveBeenCalled();

    reason.unmount();
    date.unmount();
  });
});
