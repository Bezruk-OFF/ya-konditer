import { StyleSheet, Text, type TextStyle } from 'react-native';

import { formatKopecks, type Kopecks } from '@/domain/money';
import { palette, fontSize } from '@/ui/theme';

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
  return (
    <Text
      // Сумма должна читаться как одно целое: разрыв строки между числом и ₽ выглядит небрежно.
      numberOfLines={1}
      style={[sizeStyles[size], toneStyles[tone], styles.base, style]}
    >
      {formatKopecks(value)}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: {
    fontWeight: '600',
  },
});

const sizeStyles = StyleSheet.create({
  body: { fontSize: fontSize.body },
  title: { fontSize: fontSize.title },
  display: { fontSize: fontSize.display, fontWeight: '700' },
});

const toneStyles = StyleSheet.create({
  default: { color: palette.cocoa900 },
  muted: { color: palette.textMuted, fontWeight: '500' },
  success: { color: palette.success },
  danger: { color: palette.danger },
});
