/**
 * Тесты хука [`useCalendarSignificantDates`](../hooks.ts) (этап 3.1).
 *
 * Хук — тонкая обёртка над кэшем: при `enabled` он запускает чтение и отдаёт
 * набор, при `enabled === false` не читает базу вообще. Стенд — мок-сервис
 * клиентов (как в тестах стора), без React-провайдеров: модуль
 * [`CompositionProvider`](../CompositionProvider.tsx) подменяется моком,
 * возвращающим заранее собранный стор.
 *
 * Рендера без устройства требуют только эффекты хука, поэтому здесь поднимается
 * локальный `jsdom` внутри обычного Node-окружения. Глобальный
 * `@jest-environment jsdom` не подходит: пресет React Native и JSDOM наперегонки
 * объявляют `window`, и прогон падает на «Cannot redefine property». Локальная
 * DOM-песочница этой гонки не создаёт.
 *
 * JSX в файле нет — тест написан в `.ts` (проект собирает только `*.test.ts`);
 * компонент собирается через `createElement`, типы `react-dom/client` взяты из
 * `src/types/react-dom-client.d.ts`.
 */

import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import type { ClientSignificantDateEntry } from '@/data/repositories/clients';

import { useCalendarSignificantDates } from '../hooks';
import type { ClientsService } from '../service';
import { createClientsStore } from '../store';
import type { ClientsStoreApi } from '../store';

// `clients/hooks.ts` тянет `useToday` из слоя заказов, а тот через точку
// композиции — `expo-sqlite` и `expo-asset`, которых в Node нет. Для проверки
// одного хука этот граф не нужен: подменяем слой заказов фиксированным днём.
jest.mock('@/features/orders/hooks', () => ({
  __esModule: true,
  useToday: () => '2026-12-05',
}));

/** Стор, который увидит хук; заполняется в каждом тесте до первого рендера. */
let mockStore: ClientsStoreApi | undefined;

jest.mock('../CompositionProvider', () => ({
  __esModule: true,
  useClientsStore: () => {
    if (mockStore === undefined) throw new Error('mock store не установлен');
    return mockStore;
  },
  useClientsService: () => {
    throw new Error('useClientsService не нужен в этом тесте');
  },
}));

/** Собирает клиентский сервис-заглушку: чтение всех значимых дат — мок. */
function makeService(entries: ClientSignificantDateEntry[], read = jest.fn()) {
  const listAllSignificantDates = read.mockResolvedValue(entries);
  const service = {
    clients: { listAllSignificantDates },
    orders: {},
    presets: {},
    addresses: {},
    reminders: {},
  } as unknown as ClientsService;
  return { service, listAllSignificantDates };
}

/** Результат рендера: текущее значение хука и размонтирование. */
interface Rendered {
  current: ReturnType<typeof useCalendarSignificantDates>;
  unmount: () => void;
}

/** Рендерит хук в изоляции и дожидается эффектов. */
async function renderHook(enabled: boolean, store: ClientsStoreApi): Promise<Rendered> {
  mockStore = store;

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  const holder: { value: ReturnType<typeof useCalendarSignificantDates> | null } = { value: null };
  function TestComponent() {
    holder.value = useCalendarSignificantDates(enabled);
    return null;
  }

  await act(async () => {
    root.render(createElement(TestComponent));
  });

  return {
    get current() {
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

describe('useCalendarSignificantDates', () => {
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

  it('при enabled читает набор и отдаёт его экрану', async () => {
    const entries: ClientSignificantDateEntry[] = [
      {
        dateId: 'd1',
        clientId: 'c1',
        clientName: 'Мария',
        title: 'День рождения',
        date: '1990-06-01',
        isAnnual: true,
      },
    ];
    const { service, listAllSignificantDates } = makeService(entries);
    const store = createClientsStore(service);

    const rendered = await renderHook(true, store);

    expect(listAllSignificantDates).toHaveBeenCalledTimes(1);
    expect(rendered.current.entries).toEqual(entries);
    expect(rendered.current.ready).toBe(true);
    expect(rendered.current.loading).toBe(false);

    rendered.unmount();
  });

  it('при disabled не читает базу и возвращает пустой набор', async () => {
    const { service, listAllSignificantDates } = makeService([]);
    const store = createClientsStore(service);

    const rendered = await renderHook(false, store);

    expect(listAllSignificantDates).not.toHaveBeenCalled();
    expect(rendered.current).toEqual({ entries: [], ready: false, loading: false });

    rendered.unmount();
  });
});
