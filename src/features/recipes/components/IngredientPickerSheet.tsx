import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { IngredientOption } from '@/data/repositories/ingredients';
import { formatKopecks } from '@/domain/money';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { fontSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { useIngredientOptions } from '../hooks';
import { recipesReadError } from '../recipesMessages';
import { packageLabel } from '../ingredientLabels';

/**
 * Лист выбора ингредиента для строки рецепта (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Поиск по справочнику идёт через [`useIngredientOptions`](../hooks.ts): варианты
 * приходят готовыми с ценой за базовую единицу. Выбор сообщается экрану через
 * `onSelect`, а форма строки решает, как подставить ингредиент и его единицу.
 *
 * Лист не прокручивается сам (`scrollable={false}`): список вариантов скроллится
 * собственным `ScrollView` с ограничением высоты, иначе вложенные прокрутки
 * мешали бы друг другу и поле поиска уезжало бы вместе со списком.
 */

const SEARCH_LIMIT = 20;
const SEARCH_DEBOUNCE_MS = 250;

export type IngredientPickerSheetProps = {
  visible: boolean;
  onClose: () => void;
  onSelect: (option: IngredientOption) => void;
  /**
   * Открыть форму создания нового ингредиента. Пока не задан — кнопка
   * «Создать новый ингредиент» не рендерится (обратная совместимость).
   */
  onCreateNew?: () => void;
};

export function IngredientPickerSheet({
  visible,
  onClose,
  onSelect,
  onCreateNew,
}: IngredientPickerSheetProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');

  // Ввод не «лагает»: список перечитывается с задержкой, а строка поиска
  // остаётся локальной.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(queryInput), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const { options, isLoading, isError, error, reload } = useIngredientOptions(query, SEARCH_LIMIT);

  // Поиск сбрасывается при закрытии — не эффектом, а обработчиком: `setState`
  // в теле эффекта вызывает каскадные рендеры и запрещён правилом
  // `react-hooks/set-state-in-effect`.
  const close = () => {
    setQueryInput('');
    setQuery('');
    onClose();
  };

  const pick = (option: IngredientOption) => {
    onSelect(option);
    close();
  };

  /*
    Сначала закрываем лист (сбрасываем поиск и вызываем `onClose`), затем
    навигируем: пикер — это `Modal`, он рисуется поверх навигации, поэтому
    уводить с экрана «сквозь» открытый лист нельзя (EDIT-35 §2 решение 2).
  */
  const createNew = () => {
    close();
    onCreateNew?.();
  };

  return (
    <Sheet
      visible={visible}
      title="Выбор ингредиента"
      onClose={close}
      scrollable={false}
      footer={
        onCreateNew !== undefined ? (
          <Button
            title="Создать новый ингредиент"
            variant="secondary"
            fullWidth
            onPress={createNew}
          />
        ) : undefined
      }
    >
      <Field
        label="Поиск ингредиента"
        value={queryInput}
        onChangeText={setQueryInput}
        placeholder="Название"
        hint="Если нужного нет — нажмите «Создать новый ингредиент»."
      />

      <View style={styles.listBlock}>
        {isLoading && options.length === 0 ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text accessibilityLiveRegion="polite" style={styles.hint}>
              Ищем в справочнике…
            </Text>
          </View>
        ) : isError ? (
          <View style={styles.stack}>
            <Text accessibilityRole="alert" style={styles.error}>
              Не удалось загрузить справочник
            </Text>
            <Text style={styles.hint}>{recipesReadError(error)}</Text>
            <Button title="Повторить" variant="secondary" onPress={() => void reload()} />
          </View>
        ) : options.length === 0 ? (
          <Text style={styles.hint}>
            Ничего не нашли. Уточните название или нажмите «Создать новый ингредиент».
          </Text>
        ) : (
          <View style={styles.stack}>
            {options.map((option) => (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={`${option.name}, ${formatKopecks(option.packPrice)} за упаковку ${packageLabel(
                  option.packSize,
                  option.unit,
                )}`}
                onPress={() => pick(option)}
                style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
              >
                <Text style={styles.optionName} numberOfLines={2}>
                  {option.name}
                </Text>
                <Text style={styles.optionPrice}>
                  {formatKopecks(option.packPrice)} за упаковку{' '}
                  {packageLabel(option.packSize, option.unit)}
                </Text>
              </Pressable>
            ))}
            {options.length === SEARCH_LIMIT ? (
              <Text style={styles.hint}>Уточните запрос, если нужного нет в списке.</Text>
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    listBlock: { maxHeight: 360 },
    stack: { gap: spacing.sm },
    centered: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
    option: {
      minHeight: 44,
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    optionPressed: { opacity: 0.75 },
    optionName: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    optionPrice: { fontSize: fontSize.small, color: theme.palette.textMuted },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    error: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.danger },
  });
