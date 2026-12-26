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
      {/*
        Заголовок «Ингредиент N» убран (EDIT-34 §2.3): нумерация сохраняется
        только для скринридера (accessibilityLabel строки и кнопки «Удалить»).
        Кнопка удаления перенесена в нижний левый угол карточки (правка по
        визуальному гейту).
      */}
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

      {/* Верхняя строка: количество и кнопки единиц (визуальный гейт). */}
      <View style={styles.fieldsRow}>
        <View style={styles.inputField}>
          <Field
            value={item.qty}
            onChangeText={onChangeQty}
            keyboardType="decimal-pad"
            placeholder="Количество"
            error={errors?.qty}
            disabled={disabled}
          />
        </View>
        <View style={styles.rowRight}>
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
      </View>

      {/*
        Нижняя строка: поле отхода и пояснение к нему. Пояснение выровнено
        по центру поля и по высоте не превышает его (одна строка).
      */}
      <View style={styles.fieldsRow}>
        <View style={styles.inputField}>
          <Field
            value={item.wastePct}
            onChangeText={onChangeWaste}
            keyboardType="decimal-pad"
            placeholder="Отход, %"
            error={errors?.wastePct}
            disabled={disabled}
          />
        </View>
        <View style={styles.rowRight}>
          <Text style={styles.wasteHint}>Потери при обработке</Text>
        </View>
      </View>

      {/*
        Нижний ряд карточки: итоговая сумма слева, удаление справа
        (правка по визуальному гейту). Смысл суммы («с отходом») сохранён
        в `accessibilityLabel`, но видимой подписи нет.
      */}
      <View style={styles.footerRow}>
        {/*
          Сумма выровнена по оси числа в поле «Количество»: тот же левый
          отступ, что у текста внутри `Field` (`paddingHorizontal` инпута).
        */}
        <View style={styles.costValue} accessibilityLabel="Стоимость строки с отходом">
          {lineCost === null ? (
            <Text style={styles.costPlaceholder}>—</Text>
          ) : (
            <MoneyText value={lineCost} />
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Удалить строку ${index + 1}`}
          hitSlop={8}
          onPress={onRemove}
          disabled={disabled}
          style={styles.remove}
        >
          <Text style={styles.removeText}>Удалить</Text>
        </Pressable>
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
    fieldsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    fieldGrow: { flex: 1, minWidth: 0 },
    /**
     * Правая колонка строки: дети растягиваются по ширине, а кнопки единиц и
     * текст пояснения центрируются/прижимаются собственными правилами.
     */
    rowRight: { flex: 1, minWidth: 0 },
    /**
     * Ширина поля под 7 знаков («1000000») с учётом внутренних отступов
     * (`paddingHorizontal: spacing.md`) — поля «Количество» и «Отход, %»
     * одинакового размера. Плейсхолдер-подпись при этом умещается целиком.
     */
    inputField: { width: 104 },
    /** Пояснение к полю отхода: по центру высоты поля, не выше его (`hitSlopSize`). */
    wasteHint: {
      flexShrink: 1,
      fontSize: fontSize.small,
      lineHeight: hitSlopSize,
      textAlign: 'right',
      color: theme.palette.cocoa700,
    },
    /** Кнопки единиц — по центру между полем и правым краем карточки. */
    units: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      flexShrink: 1,
      alignSelf: 'center',
    },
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
    /** Нижний ряд: удаление слева, сумма справа. */
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    /** Левый отступ совпадает с `paddingHorizontal` поля — сумма на оси числа «Количество». */
    costValue: { paddingLeft: spacing.md },
    costPlaceholder: { fontSize: fontSize.body, color: theme.palette.textMuted },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
  });
