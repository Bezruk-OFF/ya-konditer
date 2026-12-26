import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { IngredientOption } from '@/data/repositories/ingredients';
import { formatKopecks } from '@/domain/money';
import { UNITS } from '@/domain/units';
import type { Unit } from '@/domain/units';
import { useSettings } from '@/features/orders/hooks';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { useRecipe, useSaveRecipe } from '../hooks';
import { recipesReadError, recipesWriteError } from '../recipesMessages';
import { draftItemLineCost, previewRecipeCost } from '../recipePreview';
import {
  draftFromRecipe,
  emptyRecipeDraft,
  evaluateRecipeDraft,
  isSameRecipeDraft,
  newRecipeItemKey,
  toCreateRecipeInput,
  toUpdateRecipeInput,
} from '../recipeDraft';
import type { RecipeDraft, RecipeItemDraft, RecipeItemIssue } from '../recipeDraft';
import { UNIT_LABELS, unitCostLabel, unitLabel } from '../ingredientLabels';
import { consumePendingIngredientPick } from '../ingredientPickerResult';
import { IngredientPickerSheet } from './IngredientPickerSheet';
import { RecipeItemRow } from './RecipeItemRow';

/**
 * Редактор рецепта изделия (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Состав (строки ингредиентов с количеством, единицей и отходом), выход рецепта
 * и время труда. Себестоимость единицы и рекомендуемая цена считаются **живьём**
 * тем же доменом, что и репозиторий ([`previewRecipeCost`](../recipePreview.ts)),
 * и показываются с расшифровкой: ингредиенты / труд (§7.2). «Себестоимость
 * 210 ₽» без разложения доверия не вызывает.
 *
 * Единица строки ограничена совместимыми по величине — несовместимость даёт
 * сообщение под строкой, а не молчаливое сохранение (§3). Упаковка в рецепт не
 * входит: это индивидуальная затрата конкретного заказа (фаза 5.0).
 */

export type RecipeFormProps = {
  productId: string;
  productName: string;
  /** Возврат без сохранения. */
  onLeave: () => void;
};

export function RecipeForm({ productId, productName, onLeave }: RecipeFormProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const { recipe, isError, error, settled, reload } = useRecipe(productId);
  const { submit, busy } = useSaveRecipe();
  const settings = useSettings();

  const laborRateLabel = formatKopecks(settings.values.labor_rate_per_hour);

  const [edited, setEdited] = useState<RecipeDraft | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);

  const savingRef = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const draft = useMemo<RecipeDraft>(() => {
    if (edited !== null) return edited;
    if (recipe !== undefined) return draftFromRecipe(recipe);
    return emptyRecipeDraft();
  }, [edited, recipe]);

  /**
   * Основа для первой правки — текущее производное значение черновика.
   *
   * Пока пользователь не правил ничего, `edited === null`, а данные живут в
   * `draft` (из сохранённого рецепта). Раньше первая правка начиналась с
   * пустого черновика и обнуляла остальные поля — теперь обработчики берут
   * актуальный `draft` из замыкания, поэтому ничего не теряется.
   */
  const update = useCallback(
    (patch: Partial<RecipeDraft>) => {
      setEdited((current) => ({ ...(current ?? draft), ...patch }));
    },
    [draft],
  );

  const updateItem = useCallback(
    (index: number, patch: Partial<RecipeItemDraft>) => {
      setEdited((current) => {
        const base = current ?? draft;
        const items = base.items.map((item, i) => (i === index ? { ...item, ...patch } : item));
        return { ...base, items };
      });
    },
    [draft],
  );

  const addItem = useCallback(() => {
    setEdited((current) => {
      const base = current ?? draft;
      const items = [
        ...base.items,
        {
          key: newRecipeItemKey(),
          ingredientId: '',
          ingredientName: '',
          ingredientUnit: 'g' as Unit,
          packPrice: null,
          packSize: null,
          qty: '',
          unit: 'g' as Unit,
          wastePct: '',
        },
      ];
      return { ...base, items };
    });
  }, [draft]);

  const removeItem = useCallback(
    (index: number) => {
      setEdited((current) => {
        const base = current ?? draft;
        return { ...base, items: base.items.filter((_, i) => i !== index) };
      });
    },
    [draft],
  );

  const pickIngredient = useCallback(
    (index: number, option: IngredientOption) => {
      updateItem(index, {
        ingredientId: option.id,
        ingredientName: option.name,
        ingredientUnit: option.unit,
        packPrice: option.packPrice,
        packSize: option.packSize,
        unit: option.unit,
      });
    },
    [updateItem],
  );

  /*
    ПЕРЕСМОТР (правка EDIT-35 §4.2). Возврат из формы создания ингредиента.

    Экран рецепта не размонтируется при push формы создания, поэтому черновик
    и `pickerIndex` живут. Но `pickIngredient` зависит от `draft`, и фокус-эффект,
    подписанный один раз, «поймал» бы устаревшее замыкание — поэтому держим
    актуальную функцию в ref (приём `reloadRef` из каталога,
    [`catalog/index.tsx`](../../app/catalog/index.tsx:147)). Первый фокус (вход
    на экран) пропускаем: выходить из формы ещё некуда.
  */
  const pickIngredientRef = useRef(pickIngredient);
  useEffect(() => {
    pickIngredientRef.current = pickIngredient;
  }, [pickIngredient]);

  /** Строка, для которой открывали пикер и ждём подстановки. */
  const awaitingPickIndexRef = useRef<number | null>(null);

  /**
   * Открыть форму создания ингредиента из пикера (EDIT-35 §2 решение 2).
   *
   * Лист уже закрыт обработчиком пикера. Здесь запоминаем ожидающую строку,
   * сбрасываем `pickerIndex` и уводим на форму; возврат — через `router.back()`
   * из формы, черновик рецепта при этом не теряется.
   */
  const createIngredient = () => {
    if (pickerIndex === null) return;
    awaitingPickIndexRef.current = pickerIndex;
    setPickerIndex(null);
    router.push({ pathname: '/ingredients/new', params: { returnTo: 'picker' } } as Href);
  };

  const skippedFirstFocusRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!skippedFirstFocusRef.current) {
        skippedFirstFocusRef.current = true;
        return;
      }
      const index = awaitingPickIndexRef.current;
      if (index === null) return;
      awaitingPickIndexRef.current = null;
      const option = consumePendingIngredientPick();
      if (option !== null) pickIngredientRef.current(index, option);
      // Отмена создания (нет результата) — снова открываем пикер на той же строке
      // (§2 решение 5), чтобы строка не осталась «зависшей» без объяснения.
      else setPickerIndex(index);
    }, []),
  );

  const evaluation = evaluateRecipeDraft(draft);
  const fieldError = (field: keyof Omit<RecipeDraft, 'items'>): string | undefined =>
    attempted ? evaluation.fieldIssues.find((issue) => issue.field === field)?.message : undefined;

  const itemErrors = (index: number): Partial<Record<RecipeItemIssue['field'], string>> => {
    if (!attempted) return {};
    const result: Partial<Record<RecipeItemIssue['field'], string>> = {};
    for (const issue of evaluation.itemIssues) {
      if (issue.index === index) result[issue.field] = issue.message;
    }
    return result;
  };

  const preview = useMemo(
    () =>
      previewRecipeCost(
        draft,
        {
          laborRatePerHour: settings.values.labor_rate_per_hour,
        },
        settings.values.target_margin_percent,
      ),
    [draft, settings.values.labor_rate_per_hour, settings.values.target_margin_percent],
  );

  const save = async () => {
    if (savingRef.current || busy) return;
    setAttempted(true);

    if (!evaluateRecipeDraft(draft).valid) {
      scroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }

    savingRef.current = true;
    setSaveError(undefined);
    try {
      const saved = await submit(
        recipe?.id ?? null,
        toCreateRecipeInput(productId, draft),
        toUpdateRecipeInput(draft),
      );
      if (saved === undefined) return;
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: '/catalog/[id]', params: { id: productId } });
    } catch (caught) {
      setSaveError(recipesWriteError(caught));
      scroll.current?.scrollTo({ y: 0, animated: false });
      if (recipe !== undefined) void reload();
    } finally {
      savingRef.current = false;
    }
  };

  const showInitialLoading = recipe === undefined && !isError && !settled;
  const isNew = recipe === undefined && settled && !isError;
  const isDirty = recipe !== undefined ? !isSameRecipeDraft(draft, recipe) : draft.items.length > 0;
  const title = recipe?.productName ?? productName;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.content}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Назад"
              hitSlop={8}
              onPress={onLeave}
              disabled={busy}
              style={styles.backButton}
            >
              <Text style={styles.back}>Назад</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <Text style={styles.subtitle}>{isNew ? 'Новый рецепт изделия' : 'Рецепт изделия'}</Text>
          </View>

          {saveError !== undefined ? (
            <Card muted>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось сохранить рецепт
              </Text>
              <Text style={styles.text}>{saveError}</Text>
            </Card>
          ) : null}

          {showInitialLoading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Загружаем рецепт…
            </Text>
          ) : isError ? (
            <EmptyState
              title="Не удалось загрузить рецепт"
              description={recipesReadError(error)}
              actionTitle="Повторить"
              onAction={() => void reload()}
            />
          ) : (
            <>
              {/*
                Заголовок «Состав на один замес» и пояснение под ним убраны
                (EDIT-34 §2.2): список ингредиентов идёт сразу. Стили
                `blockTitle`/`hint` остаются — они нужны другим блокам.
              */}
              <Card>
                {draft.items.length === 0 ? (
                  <Text style={styles.hint}>
                    Состав пока пуст — добавьте первый ингредиент ниже.
                  </Text>
                ) : (
                  <View style={styles.items}>
                    {draft.items.map((item, index) => (
                      <RecipeItemRow
                        key={item.key}
                        item={item}
                        index={index}
                        lineCost={draftItemLineCost(item)}
                        errors={itemErrors(index)}
                        disabled={busy}
                        onPickIngredient={() => setPickerIndex(index)}
                        onChangeQty={(value) => updateItem(index, { qty: value })}
                        onChangeUnit={(unit) => updateItem(index, { unit })}
                        onChangeWaste={(value) => updateItem(index, { wastePct: value })}
                        onRemove={() => removeItem(index)}
                      />
                    ))}
                  </View>
                )}

                {attempted
                  ? evaluation.fieldIssues
                      .filter((issue) => issue.field === 'items')
                      .map((issue) => (
                        <Text key={issue.message} accessibilityRole="alert" style={styles.error}>
                          {issue.message}
                        </Text>
                      ))
                  : null}

                <Button
                  title="Добавить ингредиент"
                  variant="secondary"
                  onPress={addItem}
                  fullWidth
                  style={styles.addItemButton}
                />
              </Card>

              <Card>
                <Text style={styles.blockTitle}>Выход за один замес</Text>
                <Text style={styles.hint}>
                  Сколько изделия получается из одного замеса. Для торта на 2 кг выберите единицу
                  «кг» и количество «2».
                </Text>
                <View style={styles.fieldsRow}>
                  <View style={styles.fieldGrow}>
                    <Field
                      label={`Сколько получается, ${unitLabel(draft.yieldUnit)}`}
                      value={draft.yieldQty}
                      onChangeText={(value) => update({ yieldQty: value })}
                      keyboardType="decimal-pad"
                      placeholder="Например, 2"
                      hint={`Выход одного замеса в ${unitLabel(draft.yieldUnit)}`}
                      error={fieldError('yieldQty')}
                    />
                  </View>
                  <View style={styles.fieldGrow}>
                    <Field
                      label="Время на замес, минут"
                      value={draft.laborMinutes}
                      onChangeText={(value) => update({ laborMinutes: value })}
                      keyboardType="number-pad"
                      placeholder="Например, 45"
                      hint={`Ставка ${laborRateLabel} в час — из «Профиль» → «Себестоимость». Время умножается на ставку.`}
                      error={fieldError('laborMinutes')}
                    />
                  </View>
                </View>

                <View
                  style={styles.group}
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Единица выхода"
                >
                  <Text style={styles.groupLabel}>В чём считаем выход</Text>
                  <View style={styles.chips}>
                    {UNITS.map((unit) => (
                      <Chip
                        key={unit}
                        label={UNIT_LABELS[unit]}
                        selected={draft.yieldUnit === unit}
                        accessibilityHint="В какой единице измеряется выход"
                        onPress={() => update({ yieldUnit: unit })}
                      />
                    ))}
                  </View>
                </View>
              </Card>

              <Card muted>
                <Text style={styles.blockTitle}>Себестоимость и рекомендуемая цена</Text>

                {preview.hasItems ? (
                  <>
                    <View style={styles.breakdown}>
                      <BreakdownRow label="Ингредиенты" value={preview.cost.ingredientsCost} />
                      <BreakdownRow label="Стоимость времени" value={preview.cost.laborCost} />
                      <BreakdownRow
                        label="Себестоимость всего замеса"
                        value={preview.cost.batchCost}
                      />
                      <BreakdownRow
                        label={unitCostLabel(draft.yieldUnit)}
                        value={preview.cost.unitCost}
                        emphasis
                      />
                    </View>
                    {/*
                      Подпись приведена к семантике единицы выхода (правка №4
                      EDIT-26, §4.2): себестоимость выше — за одну единицу
                      `yieldUnit`, а в заказе пересчитывается в единицу позиции.
                      Значения блока и формула не меняются.
                    */}
                    <Text style={styles.hint}>
                      Себестоимость показана за 1 {unitLabel(draft.yieldUnit)} — за единицу выхода
                      рецепта. В заказе она пересчитывается в единицу позиции.
                    </Text>
                  </>
                ) : (
                  <Text style={styles.text}>
                    Заполните состав, выход и время — расчёт появится здесь.
                  </Text>
                )}

                {preview.hasItems ? (
                  <View style={styles.recommended}>
                    <Text style={styles.recommendedLabel}>
                      Рекомендуемая цена (маржа {settings.values.target_margin_percent} %)
                    </Text>
                    {preview.recommendedPrice === null ? (
                      <Text style={styles.text}>Цель по марже задана некорректно.</Text>
                    ) : (
                      <MoneyText value={preview.recommendedPrice} size="title" />
                    )}
                  </View>
                ) : null}

                <Text style={styles.hint}>
                  Доставка, расходы и налог в себестоимость изделия не входят. Рекомендуемая цена —
                  подсказка, она не записывается в изделие сама.
                </Text>
              </Card>

              <Card>
                <Field
                  label="Заметка к рецепту"
                  value={draft.note}
                  onChangeText={(value) => update({ note: value })}
                  multiline
                  placeholder="Например, порядок замеса или температура"
                  hint="Необязательно."
                />
              </Card>

              <Button
                title={isNew ? 'Сохранить рецепт' : 'Сохранить изменения'}
                onPress={() => void save()}
                loading={busy}
                disabled={!isDirty && !isNew}
                fullWidth
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <IngredientPickerSheet
        visible={pickerIndex !== null}
        onClose={() => setPickerIndex(null)}
        onSelect={(option) => {
          if (pickerIndex !== null) pickIngredient(pickerIndex, option);
        }}
        onCreateNew={createIngredient}
      />
    </SafeAreaView>
  );
}

/** Строка разложения: подпись слева, сумма справа. */
function BreakdownRow({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.breakdownRow}>
      {/*
        Подпись сжимается и переносится, сумма — нет: длинная подпись
        («Себестоимость одного килограмма») не должна выдавливать сумму
        за пределы блока (§7.2 «не выходить за область родителей»).
      */}
      <Text
        style={[
          emphasis ? styles.breakdownStrong : styles.breakdownLabel,
          styles.breakdownLabelText,
        ]}
      >
        {label}
      </Text>
      <MoneyText value={value} size={emphasis ? 'title' : 'body'} />
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    keyboard: { flex: 1 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.xs },
    backButton: { minHeight: hitSlopSize, justifyContent: 'center', alignItems: 'flex-start' },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    subtitle: { fontSize: fontSize.small, color: theme.palette.textMuted },
    text: { fontSize: fontSize.body, lineHeight: 22, color: theme.palette.cocoa700 },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    blockTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    error: { fontSize: fontSize.small, color: theme.palette.danger },
    items: { gap: spacing.md },
    /** Отступ кнопки от последней карточки состава — тот же шаг, что между строками (§2.1). */
    addItemButton: { marginTop: spacing.md },
    fieldsRow: { flexDirection: 'row', gap: spacing.md },
    fieldGrow: { flex: 1, minWidth: 0 },
    group: { gap: spacing.sm },
    groupLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    breakdown: { gap: spacing.sm, marginTop: spacing.sm },
    breakdownRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    breakdownLabel: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
    breakdownStrong: { fontSize: fontSize.body, fontWeight: '700', color: theme.palette.cocoa900 },
    breakdownLabelText: { flexShrink: 1, minWidth: 0 },
    recommended: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    recommendedLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });
