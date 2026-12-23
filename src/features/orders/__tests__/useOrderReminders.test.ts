/**
 * Тесты хука [`useOrderReminders`](../hooks.ts) (правка №9, EDIT-9 РЕВИЗИЯ 2 §6.3).
 *
 * Хук отвечает только за **императивный запрос разрешения ОС** без хранения его
 * состояния: `permissionGranted` удалён (РЕВИЗИЯ 2 §3.5), состояние ОС заранее
 * не читается. Запрос разрешения пишет флаг `order_reminders_prompted`.
 *
 * Стенд — мок [`CompositionProvider`](../CompositionProvider.tsx): React-дерево
 * не поднимает ни SQLite, ни нативный модуль. Рендер эффектов требует DOM,
 * поэтому внутри Node-окружения поднимается локальный `jsdom` (как в тесте
 * `clients/useCalendarSignificantDates`): глобальный `@jest-environment jsdom`
 * конфликтует с пресетом React Native.
 */

import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import type { OrdersService } from '../service';
import { useOrderReminders } from '../hooks';

/** Стаб-сервис: настраиваемый результат запроса разрешения. */
let mockPermissionState: boolean | null = null;
// Префикс `mock` обязателен: фабрика `jest.mock()` не видит внешние переменные
// без него (иначе «not allowed to reference any out-of-scope variables»).
const mockRequestPermission = jest.fn(async () => mockPermissionState === true);
const mockSetSetting = jest.fn(async () => undefined);
// Стабильные ссылки на сервис и стор: новый объект на каждый рендер заставлял
// бы `useCallback` пересоздаваться.
const mockService = {
  reminders: {
    requestPermission: mockRequestPermission,
  },
} as unknown as OrdersService;
const mockStore = { setSetting: mockSetSetting };

jest.mock('../CompositionProvider', () => ({
  __esModule: true,
  useOrdersService: () => mockService,
  useOrdersStore: () => mockStore,
}));

/** Результат рендера: текущее значение хука и размонтирование. */
interface Rendered {
  current: ReturnType<typeof useOrderReminders>;
  unmount: () => void;
}

/** Рендерит хук в изоляции и дожидается эффектов. */
async function renderHook(): Promise<Rendered> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  const holder: { value: ReturnType<typeof useOrderReminders> | null } = { value: null };
  function TestComponent() {
    holder.value = useOrderReminders();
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

describe('useOrderReminders: императивный запрос разрешения (правка №9, РЕВИЗИЯ 2)', () => {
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
    jest.clearAllMocks();
  });

  it('не читает состояние разрешения при монтировании и не отдаёт permissionGranted', async () => {
    mockPermissionState = true;

    const rendered = await renderHook();

    // Состояние ОС заранее не читается, а в результате нет `permissionGranted`.
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(rendered.current).not.toHaveProperty('permissionGranted');

    rendered.unmount();
  });

  it('запрос разрешения пишет флаг order_reminders_prompted и возвращает результат', async () => {
    mockPermissionState = true;

    const rendered = await renderHook();

    let granted = false;
    await act(async () => {
      granted = await rendered.current.requestPermission();
    });

    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(mockSetSetting).toHaveBeenCalledWith('order_reminders_prompted', true);
    expect(granted).toBe(true);

    rendered.unmount();
  });

  it('отказ в разрешении также фиксирует флаг, возвращая false', async () => {
    mockPermissionState = false;

    const rendered = await renderHook();

    let granted = true;
    await act(async () => {
      granted = await rendered.current.requestPermission();
    });

    expect(mockSetSetting).toHaveBeenCalledWith('order_reminders_prompted', true);
    expect(granted).toBe(false);

    rendered.unmount();
  });
});
