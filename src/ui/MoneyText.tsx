import { StyleSheet, Text, type TextStyle } from 'react-native';

import { formatKopecks, type Kopecks } from '@/domain/money';
import { fontSize } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

/**
 * Отображение суммы в интерфейсе.
 *
 * Единственное место, где копейки превращаются в текст с символом рубля.
 * Если форматирование понадобится изменить, это произойдёт здесь,
 * а не в двадцати экранах по всему приложению.
 */

export type MoneyTextProps = {
  /** Сумма в копейках. Не рубли: см. src/domain/money.ts. */
  value: Kopecks;
  /** Крупный размер для итоговых сумм: «к оплате», «выручка». */
  size?: 'body' | 'title' | 'display';
  /** Смысловая подсветка: доход зелёным, долг красным. */
  tone?: 'default' | 'muted' | 'success' | 'danger';
  style?: TextStyle;
};

export function MoneyText({ value, size = 'body', tone = 'default', style }: MoneyTextProps) {
  // Размер берётся из статических токенов, цвет — из runtime-темы: смена темы
  // перекрашивает сумму, не меняя её кегль (этап D, EDIT-8 §5.2).
  const sizeStyles = useThemedStyles(createSizeStyles);
  const toneStyles = useThemedStyles(createToneStyles);

  return (
    <Text
      // Сумма должна читаться как одно целое: разрыв строки между числом и ₽ выглядит небрежно.
      numberOfLines={1}
      style={[sizeStyles[size], toneStyles[tone], baseStyle, style]}
    >
      {formatKopecks(value)}
    </Text>
  );
}

const baseStyle = StyleSheet.create({
  base: {
    fontWeight: '600',
  },
}).base;

const createSizeStyles = () =>
  StyleSheet.create({
    body: { fontSize: fontSize.body },
    title: { fontSize: fontSize.title },
    display: { fontSize: fontSize.display, fontWeight: '700' },
  });

/** Смысловые цвета — из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createToneStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    default: { color: theme.palette.cocoa900 },
    muted: { color: theme.palette.textMuted, fontWeight: '500' },
    success: { color: theme.palette.success },
    danger: { color: theme.palette.danger },
  });
