/**
 * Строка с подписью и суммой для блоков экрана «Финансы» (этап 5, фаза 5.4).
 *
 * Один примитив для всех блоков: сводки, налога, прибыли и затрат заказа.
 * Он реализует правило §7.2 «каждая цифра — с расшифровкой»: подпись, сумма
 * и необязательная подсказка, объясняющая, как цифра получилась. Итоговая строка
 * выделяется крупнее — пользователь видит, куда смотреть, не только по цвету.
 */

import { StyleSheet, Text, View } from 'react-native';

import { MoneyText } from '@/ui/MoneyText';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import type { MoneyLine } from '../financeView';

export type MoneyLineRowProps = {
  line: MoneyLine & { isTotal?: boolean };
  /**
   * Вертикальное выравнивание строки. По умолчанию `flex-start` — подпись и
   * подсказка прижаты к верху. Итоговые строки карточки заказа передают
   * `center`, чтобы подпись встала на одну линию с крупной суммой (EDIT-19).
   */
  align?: 'flex-start' | 'center';
};

export function MoneyLineRow({ line, align = 'flex-start' }: MoneyLineRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const isTotal = line.isTotal === true;

  return (
    <View style={[styles.row, align === 'center' && styles.rowCenter]}>
      <View style={styles.info}>
        <Text style={[styles.label, isTotal && styles.totalLabel]}>{line.label}</Text>
        {line.hint !== undefined && line.hint !== '' ? (
          <Text style={styles.hint}>{line.hint}</Text>
        ) : null}
      </View>
      <MoneyText
        value={line.value}
        tone={line.tone}
        size={isTotal ? 'title' : 'body'}
        style={isTotal ? styles.totalValue : undefined}
      />
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    rowCenter: { alignItems: 'center' },
    info: { flex: 1, minWidth: 0, gap: 2 },
    label: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
    totalLabel: { fontWeight: '700', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.caption, color: theme.palette.textMuted, lineHeight: 16 },
    totalValue: { fontWeight: '700' },
  });
