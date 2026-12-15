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
import { fontSize, palette, spacing } from '@/ui/theme';

import type { MoneyLine } from '../financeView';

export type MoneyLineRowProps = {
  line: MoneyLine & { isTotal?: boolean };
};

export function MoneyLineRow({ line }: MoneyLineRowProps) {
  const isTotal = line.isTotal === true;

  return (
    <View style={styles.row}>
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

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontSize: fontSize.body, color: palette.cocoa700 },
  totalLabel: { fontWeight: '700', color: palette.cocoa900 },
  hint: { fontSize: fontSize.caption, color: palette.textMuted, lineHeight: 16 },
  totalValue: { fontWeight: '700' },
});
