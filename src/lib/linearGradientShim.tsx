/**
 * Локальный шим линейного градиента для `react-native-gifted-charts` на web.
 *
 * Зачем он нужен. На нативной платформе библиотека графиков с React Native
 * 0.87+ использует собственный `NativeLinearGradient` и градиентный пакет ей не
 * требуется. На web же ветка выбора другая: библиотека пробует
 * `react-native-linear-gradient`, затем `expo-linear-gradient`, и, не найдя
 * ни одного, **бросает ошибку при загрузке модуля** — экран «Финансы» падает
 * ещё до первого рендера.
 *
 * Почему не ставим `expo-linear-gradient`. Новые npm-зависимости в этом этапе
 * запрещены. Но `react-native-svg` уже в зависимостях проекта, а он умеет
 * рисовать линейный градиент — этим и пользуемся: шим повторяет публичный
 * контракт ожидаемого пакета (`LinearGradient` с полями `colors`, `style`,
 * `start`, `end`, `children`).
 *
 * Метро подставляет этот модуль вместо `react-native-linear-gradient`
 * (см. `metro.config.js`), поэтому исходный код библиотеки не правится:
 * пакет в `node_modules` остаётся нетронутым.
 *
 * Наш график выручки рисует плоские столбцы (`frontColor`), градиент ему не
 * нужен, — шим существует ровно для того, чтобы модуль загружался без ошибки.
 */

import { useId, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from 'react-native-svg';

export interface LinearGradientShimProps {
  style?: StyleProp<ViewStyle>;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  colors: string[];
  locations?: number[];
  children?: ReactNode;
}

/**
 * Линейный градиент на `react-native-svg`.
 *
 * Направление фиксировано вертикальным (`x1=0, y1=0, x2=0, y2=1`): это
 * единственное направление, которое использует библиотека графиков. Пустой
 * список цветов безопасно заменяется прозрачным — компонент не должен падать
 * из-за данных.
 */
export function LinearGradient({ style, colors, locations, children }: LinearGradientShimProps) {
  // Уникальный идентификатор: несколько градиентов на экране не должны
  // перекрывать определения друг друга в SVG.
  const gradientId = `ya-konditer-gradient-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const palette = Array.isArray(colors) && colors.length > 0 ? colors : ['transparent'];
  const offsets =
    locations !== undefined && locations.length === palette.length
      ? locations
      : palette.map((_, index) => (palette.length === 1 ? 0 : index / (palette.length - 1)));

  return (
    <View style={[styles.container, style]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <SvgLinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {palette.map((color, index) => (
              <Stop
                key={`${color}-${index}`}
                offset={String(offsets[index] ?? 0)}
                stopColor={color}
              />
            ))}
          </SvgLinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
      {children}
    </View>
  );
}

export default LinearGradient;

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
});
