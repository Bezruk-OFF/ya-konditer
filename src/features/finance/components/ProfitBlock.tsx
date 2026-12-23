/**
 * Налог НПД и чистая прибыль (этап 5, фаза 5.4, §7.2, §3.4).
 *
 * Оба блока идут с расшифровкой: одиночное «налог 2 000 ₽» или «прибыль
 * 12 000 ₽» не даёт проверить цифру. Строки налога и прибыли считает чистая
 * модель [`taxLines()`](../financeView.ts:400) и [`profitLines()`](../financeView.ts:465)
 * из готовых доменных значений — вторая формула налога или прибыли не создаётся.
 *
 * Оговорка [`TAX_DISCLAIMER`](../../../domain/tax.ts:127) показывается рядом
 * с цифрой налога, только когда налог больше нуля (§3.4).
 */

import { StyleSheet, Text, View } from 'react-native';

import type { ProfitBreakdown, TaxBreakdown } from '@/domain/tax';
import { Card } from '@/ui/Card';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { MoneyLineRow } from './MoneyLineRow';
import { profitLines, profitMarginText, taxDisclaimerText, taxLines } from '../financeView';

export type ProfitBlockProps = {
  tax: TaxBreakdown;
  profit: ProfitBreakdown;
};

export function ProfitBlock({ tax, profit }: ProfitBlockProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const disclaimer = taxDisclaimerText(tax);
  const marginText = profitMarginText(profit);

  return (
    <>
      <Card>
        <Text style={styles.title}>Налог НПД</Text>
        <Text style={styles.hint}>
          Ставки задаются в профиле, раздел «Налог (НПД)». Считается по фактически полученным
          деньгам, тип клиента берётся из заказа.
        </Text>

        <View style={styles.lines}>
          {taxLines(tax).map((line) => (
            <MoneyLineRow key={line.key} line={line} />
          ))}
        </View>

        {disclaimer !== null ? (
          // Роль `note` недопустима в React Native и роняет приложение на Android.
          // Оговорка читается текстом; отдельная роль не нужна.
          <Text style={styles.disclaimer}>{disclaimer}</Text>
        ) : null}
      </Card>

      <Card>
        <View style={styles.head}>
          <Text style={styles.title}>Чистая прибыль</Text>
          {marginText !== null ? <Text style={styles.badge}>{marginText}</Text> : null}
        </View>

        <View style={styles.lines}>
          {profitLines(profit).map((line) => (
            <MoneyLineRow key={line.key} line={line} />
          ))}
        </View>
      </Card>
    </>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    badge: {
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
      backgroundColor: theme.palette.surfaceMuted,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      overflow: 'hidden',
    },
    lines: {
      marginTop: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.palette.border,
    },
    disclaimer: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      color: theme.palette.warning,
      lineHeight: 20,
    },
  });
