import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatKopecks } from '@/domain/money';
import type { Unit } from '@/domain/units';
import { MoneyText } from '@/ui/MoneyText';
import { Field } from '@/ui/Field';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { compatibleUnits, packageLabel, unitLabel } from '../ingredientLabels';
import type { RecipeItemDraft } from '../recipeDraft';

/**
 * Строка состава рецепта (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Показывает выбранный ингредиент, его количество, единицу и процент отхода.
 * Единицы ограничены совместимыми по величине: для ингредиента в граммах
 * предлагаются только «г» и «кг» — попытка несовместимой конверсии запрещена
 * на входе, а не отсекается молчаливым сохранением (§3).
 *
 * Строка несёт только оформление и обработчики: значения приходят из черновика
 * экрана, ошибки — из [`evaluateRecipeDraft`](../recipeDraft.ts). Стоимость
 * строки не считается здесь — её показывает разложение себестоимости из домена.
 */

export type RecipeItemRowProps = {
  item: RecipeItemDraft;
  index: number;
  /** Копейки стоимости строки без деления на выход; `null` — строка неполна. */
  lineCost: number | null;
  /** Ошибки полей строки, собранные экраном из оценки черновика. */
  errors?: Partial<Record<'ingredientId' | 'qty' | 'unit' | 'wastePct', string>>;
  disabled?: boolean;
  onPickIngredient: () => void;
  onChangeQty: (value: string) => void;
  onChangeUnit: (unit: Unit) => void;
  onChangeWaste: (value: string) => void;
  onRemove: () => void;
};

export function RecipeItemRow({
  item,
  index,
  lineCost,
  errors,
  disabled = false,
  onPickIngredient,
  onChangeQty,
  onChangeUnit,
  onChangeWaste,
  onRemove,
}: RecipeItemRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const units = compatibleUnits(item.ingredientUnit);
  const hasIngredient = item.ingredientId !== '';
  const ingredientError = errors?.ingredientId;

  return (
    <View style={styles.card} accessibilityLabel={`Строка состава ${index + 1}`}>
      <View style={styles.header}>
        <Text style={styles.index}>Ингредиент {index + 1}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Убрать строку ${index + 1}`}
          hitSlop={8}
          onPress={onRemove}
          disabled={disabled}
          style={styles.remove}
        >
          <Text style={styles.removeText}>Убрать</Text>
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          hasIngredient
            ? `Ингредиент: ${item.ingredientName}. Нажмите, чтобы заменить`
            : 'Выбрать ингредиент'
        }
        onPress={onPickIngredient}
        disabled={disabled}
        style={({ pressed }) => [styles.picker, pressed && styles.pickerPressed]}
      >
        <Text style={[styles.pickerText, !hasIngredient && styles.pickerPlaceholder]}>
          {hasIngredient ? item.ingredientName : 'Выбрать ингредиент'}
        </Text>
        {hasIngredient && item.packPrice !== null && item.packSize !== null ? (
          <Text style={styles.pickerHint}>
            Цена ингредиента — {formatKopecks(item.packPrice)} за упаковку{' '}
            {packageLabel(item.packSize, item.ingredientUnit)}
          </Text>
        ) : null}
      </Pressable>
      {ingredientError !== undefined ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {ingredientError}
        </Text>
      ) : null}

      <View style={styles.fieldsRow}>
        <View style={styles.fieldGrow}>
          <Field
            label="Количество"
            value={item.qty}
            onChangeText={onChangeQty}
            keyboardType="decimal-pad"
            placeholder="Например, 250"
            error={errors?.qty}
            disabled={disabled}
          />
        </View>
        <View style={styles.fieldGrow}>
          <Field
            label="Отход, %"
            value={item.wastePct}
            onChangeText={onChangeWaste}
            keyboardType="decimal-pad"
            placeholder="0"
            hint="Потери при обработке"
            error={errors?.wastePct}
            disabled={disabled}
          />
        </View>
      </View>

      <View style={styles.unitBlock}>
        <Text style={styles.unitLabel}>Единица количества</Text>
        <View style={styles.units}>
          {units.map((unit) => {
            const selected = item.unit === unit;
            return (
              <Pressable
                key={unit}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled }}
                accessibilityLabel={unitLabel(unit)}
                onPress={() => onChangeUnit(unit)}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.unitChip,
                  selected && styles.unitChipSelected,
                  (pressed || disabled) && styles.dimmed,
                ]}
              >
                <Text style={[styles.unitChipText, selected && styles.unitChipTextSelected]}>
                  {selected ? '✓ ' : ''}
                  {unitLabel(unit)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {errors?.unit !== undefined ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {errors.unit}
          </Text>
        ) : null}
      </View>

      <View style={styles.costRow}>
        <Text style={styles.costLabel}>Стоимость строки с отходом</Text>
        {lineCost === null ? (
          <Text style={styles.costPlaceholder}>—</Text>
        ) : (
          <MoneyText value={lineCost} />
        )}
      </View>
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    card: {
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    index: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.textMuted },
    remove: {
      minHeight: spacing.xl,
      minWidth: hitSlopSize,
      justifyContent: 'center',
      alignItems: 'flex-end',
    },
    removeText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.danger },
    picker: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surfaceMuted,
    },
    pickerPressed: { opacity: 0.8 },
    pickerText: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    pickerPlaceholder: { color: theme.palette.textMuted, fontWeight: '500' },
    pickerHint: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    fieldsRow: { flexDirection: 'row', gap: spacing.md },
    fieldGrow: { flex: 1, minWidth: 0 },
    unitBlock: { gap: spacing.sm },
    unitLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    units: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    unitChip: {
      minHeight: hitSlopSize,
      minWidth: hitSlopSize,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
    },
    unitChipSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.caramel,
    },
    unitChipText: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    unitChipTextSelected: { color: theme.palette.cocoa900 },
    dimmed: { opacity: 0.7 },
    costRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    costLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
    costPlaceholder: { fontSize: fontSize.body, color: theme.palette.textMuted },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
  });
