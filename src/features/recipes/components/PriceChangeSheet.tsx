import { StyleSheet, Text, View } from 'react-native';

import type { RecipeCostChange } from '@/data/repositories/ingredients';
import type { Unit } from '@/domain/units';
import { Button } from '@/ui/Button';
import { MoneyText } from '@/ui/MoneyText';
import { Sheet } from '@/ui/Sheet';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { baseUnitLabel, recipesCountLabel } from '../ingredientLabels';

/**
 * Диалог подтверждения смены цены ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Изменение цены ингредиента — не косметика: от него поедет себестоимость всех
 * активных рецептов с этим ингредиентом. Показываем обе цены за базовую единицу
 * и построчно, как изменится себестоимость единицы изделия по каждому рецепту.
 *
 * Кондитер подтверждает **осознанно**: до нажатия «Обновить» ничего не пишется
 * ([`applyPriceChange`](../../data/repositories/ingredients.ts) вызывается экраном
 * только из подтверждения). Отмена оставляет прежнюю цену. Снимки прошлых
 * заказов здесь не упоминаются как изменяемые — они неприкосновенны (§6, §7).
 *
 * Компонент презентационный: он не читает базу и не пишет её, а сообщает экрану
 * о решении через `onConfirm`/`onCancel`.
 */

export type PriceChangeSheetProps = {
  visible: boolean;
  ingredientName: string;
  /** Базовая единица измерения ингредиента. */
  unit: Unit;
  /** Копейки за базовую единицу до изменения. */
  oldBaseUnitPrice: number;
  /** Копейки за базовую единицу после изменения. */
  newBaseUnitPrice: number;
  /** Затронутые активные рецепты: обе себестоимости единицы изделия. */
  impact: readonly RecipeCostChange[];
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function PriceChangeSheet({
  visible,
  ingredientName,
  unit,
  oldBaseUnitPrice,
  newBaseUnitPrice,
  impact,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: PriceChangeSheetProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const changed = oldBaseUnitPrice !== newBaseUnitPrice;
  const hasImpact = impact.length > 0;

  const footer = (
    <View style={styles.footer}>
      <Button title="Обновить" onPress={onConfirm} loading={busy} disabled={!changed} fullWidth />
      <Button title="Отменить" variant="secondary" onPress={onCancel} disabled={busy} fullWidth />
    </View>
  );

  return (
    <Sheet
      visible={visible}
      title="Изменить цену ингредиента?"
      onClose={onCancel}
      dismissible={!busy}
      footer={footer}
    >
      <View style={styles.stack}>
        <Text style={styles.name}>{ingredientName}</Text>

        <View style={styles.priceRow}>
          <Text style={styles.priceLabel}>Цена за 1 {baseUnitLabel(unit)} (справочно)</Text>
          <View style={styles.priceValues}>
            <MoneyText value={oldBaseUnitPrice} tone="muted" />
            <Text style={styles.arrow} accessibilityLabel="изменится на">
              →
            </Text>
            <MoneyText value={newBaseUnitPrice} />
          </View>
        </View>

        {!changed ? (
          <Text style={styles.hint}>Цена за базовую единицу не изменилась — сохранять нечего.</Text>
        ) : null}

        {changed && !hasImpact ? (
          <Text style={styles.hint}>
            Эта цена не затрагивает ни одного активного рецепта. Прошлые заказы останутся как были.
          </Text>
        ) : null}

        {changed && hasImpact ? (
          <>
            <Text style={styles.sectionTitle}>
              Затронет {recipesCountLabel(impact.length)}: себестоимость единицы изделия изменится
            </Text>
            <View style={styles.list}>
              {impact.map((change) => (
                <View key={change.recipeId} style={styles.costRow}>
                  <Text style={styles.costName} numberOfLines={2}>
                    {change.productName}
                  </Text>
                  <View style={styles.priceValues}>
                    <MoneyText value={change.oldUnitCost} tone="muted" />
                    <Text style={styles.arrow} accessibilityElementsHidden>
                      →
                    </Text>
                    <MoneyText value={change.newUnitCost} />
                  </View>
                </View>
              ))}
            </View>
            <Text style={styles.note}>
              Снимки уже оформленных заказов не изменятся — новую цену увидят только будущие заказы
              и сами рецепты.
            </Text>
          </>
        ) : null}

        {error !== undefined ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    stack: { gap: spacing.md },
    footer: { gap: spacing.sm },
    name: { fontSize: fontSize.subtitle, fontWeight: '700', color: theme.palette.cocoa900 },
    priceRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.palette.surfaceMuted,
    },
    priceLabel: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    priceValues: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    arrow: { fontSize: fontSize.body, color: theme.palette.textMuted },
    sectionTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    list: { gap: spacing.sm },
    costRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: theme.palette.border,
    },
    costName: {
      flexShrink: 1,
      fontSize: fontSize.body,
      color: theme.palette.cocoa900,
      minWidth: 0,
    },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    note: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
  });
