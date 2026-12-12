/**
 * Минимальное объявление типов для `react-dom/client`.
 *
 * Пакет `@types/react-dom` в проект не установлен (React Native использует
 * `react-native`, а не DOM), но тест хука [`useCalendarSignificantDates`](../features/clients/__tests__/useCalendarSignificantDates.test.ts)
 * рендерит крошечный компонент через `react-dom/client`, чтобы проверить флаг
 * `enabled`. Чтобы не тянуть лишнюю зависимость в `devDependencies`, здесь
 * объявлен только тот минимум API, который реально используется.
 */
declare module 'react-dom/client' {
  import type { ReactNode } from 'react';

  interface Root {
    render(children: ReactNode): void;
    unmount(): void;
  }

  export function createRoot(container: Element | DocumentFragment): Root;
}
