import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_SCHEME,
  pickPalette,
  resolveTheme,
} from '@/domain/theme';
import type { EffectiveTheme, Palette, ThemeMode, ThemeScheme } from '@/domain/theme';

/**
 * Runtime-тема приложения (этап C правки №3, EDIT-8 §4.1).
 *
 * От темы зависит **только палитра**: статические токены
 * (`spacing`/`radius`/`fontSize`/`hitSlopSize`) остаются в [`src/ui/theme.ts`](theme.ts:1)
 * и импортируются напрямую, без контекста. Компоненты не читают настройки
 * напрямую — только [`useTheme()`](ThemeProvider.tsx:…) или
 * [`useThemedStyles()`](useThemedStyles.ts:1), поэтому «какая тема сейчас»
 * имеет одну точку правды (§2 п. 2).
 *
 * ПЕРЕСМОТР (правило «не удалять выполненные пункты»). Прежний статический
 * экспорт [`palette`](theme.ts:36) сохраняет имя и значения и остаётся светлой
 * схемой `cocoa` по умолчанию — он не удалён, но перестаёт быть источником
 * цвета в компонентах (§5.2, §5.4 п. 3 EDIT-8).
 */

/**
 * Значение контекста темы.
 *
 * `scheme` — эффективная тема (`light`/`dark`) после разрешения режима
 * и системной схемы; `mode`/`lightScheme` — сырые значения из настроек,
 * нужные экрану профиля для отрисовки выбранных вариантов (§4.4).
 */
export interface ThemeValue {
  /** Эффективная тема: light или dark. */
  scheme: EffectiveTheme;
  /** Режим из настроек (для экрана профиля). */
  mode: ThemeMode;
  /** Светлая схема из настроек (для экрана профиля). */
  lightScheme: ThemeScheme;
  /** Активная палитра: 24 токена текущей темы. */
  palette: Palette;
}

export interface ThemeProviderProps {
  /**
   * Режим темы из снимка настроек. До загрузки снимка (`loaded === false`)
   * игнорируется в пользу предварительной `system`-темы (§2 п. 9, §5.4 п. 1).
   */
  mode?: ThemeMode;
  /** Светлая схема из снимка настроек. */
  lightScheme?: ThemeScheme;
  /** Загружен ли снимок настроек. `false` — показываем предварительную тему. */
  loaded?: boolean;
  children: ReactNode;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/**
 * Раздаёт эффективную палитру подписчикам через контекст.
 *
 * ПЕРЕСМОТР §4.1 EDIT-8. В спецификации провайдер читает `useSettings()`
 * напрямую. Здесь режим и схема приходят **пропсами**, а их чтение выполняет
 * тонкий обёртка [`SettingsThemeProvider`](../../app/_layout.tsx:…): провайдер
 * монтируется и на web без базы (§4.1: «на web без базы раздел не рисуется»),
 * где `OrdersServiceProvider` отсутствует и `useSettings()` бросил бы ошибку.
 * Разделение сохраняет контракт (провайдер внутри провайдеров данных,
 * снаружи навигации) и не создаёт циклический импорт `ui` → `features`.
 *
 * Предварительная тема до загрузки снимка — `resolveTheme('system', ОС)`:
 * она совпадает с итоговой в дефолтном сценарии `system`, поэтому подмена
 * незаметна.
 */
export function ThemeProvider({
  mode = DEFAULT_THEME_MODE,
  lightScheme = DEFAULT_THEME_SCHEME,
  loaded = false,
  children,
}: ThemeProviderProps) {
  // Смена темы ОС перерисовывает подписчиков автоматически (§4.1).
  const systemScheme = useColorScheme();

  // До загрузки снимка настроек — предварительная `system`-тема.
  const effectiveMode: ThemeMode = loaded ? mode : 'system';
  const scheme = resolveTheme(effectiveMode, systemScheme ?? 'light');

  const value = useMemo<ThemeValue>(
    () => ({
      scheme,
      mode,
      lightScheme,
      // `pickPalette` тотален: `scheme` уже разрешён, светлая схема применяется
      // только в светлой теме, в тёмной отдаётся `darkPalette` (§2 п. 6).
      palette: pickPalette(scheme, lightScheme),
    }),
    [scheme, mode, lightScheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Текущая тема. Бросает ошибку вне провайдера вместо возврата `null`:
 * компонент, отрисованный без темы, должен быть заметен, а не молча
 * получить светлую палитру.
 */
export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);

  if (value === null) {
    throw new Error('useTheme вызван вне ThemeProvider');
  }

  return value;
}
