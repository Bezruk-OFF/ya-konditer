import { useMemo } from 'react';

import { useTheme } from '@/ui/ThemeProvider';
import type { ThemeValue } from '@/ui/ThemeProvider';

/**
 * Строит стили из runtime-палитры и кэширует результат (этап C, EDIT-8 §5.2).
 *
 * Проблема: `StyleSheet.create({ … palette.… })` на уровне модуля вычисляется
 * один раз при загрузке и не может зависеть от runtime-темы. Решение —
 * «фабрика стилей + хелпер»: фабрика объявляется на уровне модуля, а кэш
 * привязан к ссылке темы.
 *
 * Кэш оправдан производительностью (§5.4 п. 2): без него смена темы
 * пересоздавала бы стили на каждом кадре. Провайдер пересобирает значение темы
 * только при смене `scheme`/`mode`/`lightScheme`, поэтому ссылка на `theme`
 * стабильна внутри одной темы и палитра пересобирается один раз.
 *
 * Пример:
 *
 * ```tsx
 * const createStyles = (t: ThemeValue) =>
 *   StyleSheet.create({ card: { backgroundColor: t.palette.surface, padding: spacing.lg } });
 *
 * function Card() {
 *   const styles = useThemedStyles(createStyles);
 *   return <View style={styles.card} />;
 * }
 * ```
 */
export function useThemedStyles<T>(factory: (theme: ThemeValue) => T): T {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}
