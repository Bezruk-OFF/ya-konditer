import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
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

import type { IngredientView } from '@/data/repositories/ingredients';
import type { Unit } from '@/domain/units';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { recipesReadError, recipesWriteError } from '../recipesMessages';
import { useIngredient, useSaveIngredient } from '../hooks';
import {
  draftFromIngredient,
  emptyIngredientDraft,
  evaluateIngredientDraft,
  naturalPackageUnit,
  toCreateIngredientInput,
  toUpdateIngredientInput,
} from '../ingredientDraft';
import type { IngredientDraft } from '../ingredientDraft';
import {
  BASE_UNIT_OPTIONS,
  UNIT_LABELS,
  baseUnitLabel,
  formatQuantity,
  packageUnitOptions,
  unitLabel,
} from '../ingredientLabels';

/**
 * Форма создания и редактирования ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Один компонент обслуживает оба сценария: `ingredientId === null` — создание,
 * иначе — редактирование. Ввод: название, базовая единица, цена за фасовку и
 * размер фасовки. Цена за базовую единицу **показывается**, но не вводится:
 * её считает домен [`baseUnitPriceKopecks`](../../domain/units.ts), а материализует
 * репозиторий — доверять готовому числу из формы нельзя (§5.1).
 *
 * Размер фасовки указывается в той же базовой единице, что выбрана у
 * ингредиента: «упаковка 1000 г» при базовой единице `g`. Смена цены с
 * последствиями для активных рецептов выполняется осознанно на карточке
 * ингредиента ([`PriceChangeSheet`](./PriceChangeSheet.tsx)), а не мимоходом из
 * формы, поэтому здесь цена пишется обычным `update`.
 */

export type IngredientFormProps = {
  /** `null` — создание нового ингредиента. */
  ingredientId: string | null;
  /**
   * Куда вести после сохранения; по умолчанию — назад или к списку.
   *
   * ПЕРЕСМОТР (правка EDIT-35 §3.2): вторым аргументом отдаём готовый
   * [`IngredientView`](../../data/repositories/ingredients.ts:62), чтобы вызывающий
   * (например, [`new.tsx`](../../app/ingredients/new.tsx:1) по пути из пикера)
   * мог построить вариант подстановки без повторного чтения из стора. Расширение
   * аддитивное: существующий вызов в [`edit.tsx`](../../app/ingredients/edit.tsx:45)
   * второй аргумент просто игнорирует.
   */
  onSaved?: (id: string, ingredient: IngredientView) => void;
  /** Возврат без сохранения. */
  onLeave: () => void;
};

export function IngredientForm({ ingredientId, onSaved, onLeave }: IngredientFormProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const { ingredient, isError, error, settled, reload } = useIngredient(ingredientId);
  const { submit, busy } = useSaveIngredient();

  /** Правки пользователя; `null` — «ещё не правил», тогда показываем базу. */
  const [edited, setEdited] = useState<IngredientDraft | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();

  const savingRef = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const draft = useMemo<IngredientDraft>(() => {
    if (edited !== null) return edited;
    if (ingredientId !== null && ingredient !== undefined) return draftFromIngredient(ingredient);
    return emptyIngredientDraft();
  }, [edited, ingredient, ingredientId]);

  /**
   * Основа первой правки — текущий черновик, а не пустой: иначе первое же
   * изменение поля обнулило бы остальные загруженные значения. Актуальный
   * `draft` берётся из замыкания.
   */
  const update = useCallback(
    (patch: Partial<IngredientDraft>) => {
      setEdited((current) => ({ ...(current ?? draft), ...patch }));
    },
    [draft],
  );

  const evaluation = evaluateIngredientDraft(draft);
  const fieldError = (field: keyof IngredientDraft): string | undefined =>
    attempted ? evaluation.issues.find((issue) => issue.field === field)?.message : undefined;

  const save = async () => {
    if (savingRef.current || busy) return;
    setAttempted(true);

    if (!evaluateIngredientDraft(draft).valid) {
      scroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }

    savingRef.current = true;
    setSaveError(undefined);
    try {
      const saved = await submit(
        ingredientId,
        toCreateIngredientInput(draft),
        toUpdateIngredientInput(draft),
      );
      if (saved === undefined) return;
      if (onSaved !== undefined) onSaved(saved.id, saved);
      else if (router.canGoBack()) router.back();
      else router.replace('/ingredients');
    } catch (caught) {
      setSaveError(recipesWriteError(caught));
      scroll.current?.scrollTo({ y: 0, animated: false });
      if (ingredientId !== null) void reload();
    } finally {
      savingRef.current = false;
    }
  };

  const title = ingredientId === null ? 'Новый ингредиент' : 'Ингредиент';
  const showLoading = ingredientId !== null && ingredient === undefined && !isError;
  const notFound = ingredientId !== null && settled && ingredient === undefined && !isError;
  const priceUnderstood = evaluation.packSizeInBase !== null && evaluation.packSizeInBase > 0;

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
          </View>

          {saveError !== undefined ? (
            <Card muted>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось сохранить
              </Text>
              <Text style={styles.text}>{saveError}</Text>
            </Card>
          ) : null}

          {showLoading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Загружаем ингредиент…
            </Text>
          ) : isError ? (
            <EmptyState
              title="Не удалось загрузить ингредиент"
              description={recipesReadError(error)}
              actionTitle="Повторить"
              onAction={() => void reload()}
            />
          ) : notFound ? (
            <EmptyState
              title="Ингредиент не найден"
              description="Возможно, ссылка устарела или запись удалена."
              actionTitle="К справочнику"
              onAction={onLeave}
            />
          ) : (
            <>
              <Card>
                <Field
                  label="Название"
                  required
                  value={draft.name}
                  onChangeText={(value) => update({ name: value })}
                  placeholder="Например, Мука пшеничная"
                  hint="Так ингредиент появится в составе рецепта."
                  error={fieldError('name')}
                />

                <View
                  style={styles.group}
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Базовая единица"
                >
                  <Text style={styles.groupLabel}>Базовая единица</Text>
                  <View style={styles.chips}>
                    {BASE_UNIT_OPTIONS.map((unit: Unit) => (
                      <Chip
                        key={unit}
                        label={UNIT_LABELS[unit]}
                        selected={draft.unit === unit}
                        accessibilityHint="Цена будет считаться за эту единицу"
                        onPress={() => update({ unit, packageUnit: naturalPackageUnit(unit) })}
                      />
                    ))}
                  </View>
                  <Text style={styles.hint}>
                    Цена и фасовка считаются за неё. Для муки это «г», для молока — «мл», для яиц —
                    «шт.».
                  </Text>
                </View>

                <Field
                  label="Цена за упаковку, ₽"
                  value={draft.packPrice}
                  onChangeText={(value) => update({ packPrice: value })}
                  keyboardType="decimal-pad"
                  placeholder="Например, 110"
                  hint="Сколько стоит купленная упаковка целиком."
                  error={fieldError('packPrice')}
                />

                <View
                  style={styles.group}
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Единица размера фасовки"
                >
                  <Text style={styles.groupLabel}>Фасовка указана в</Text>
                  <View style={styles.chips}>
                    {packageUnitOptions(draft.unit).map((unit) => (
                      <Chip
                        key={unit}
                        label={UNIT_LABELS[unit]}
                        selected={draft.packageUnit === unit}
                        accessibilityHint="В какой единице указан размер упаковки"
                        onPress={() => update({ packageUnit: unit })}
                      />
                    ))}
                  </View>
                </View>

                <Field
                  label={`Размер упаковки, ${unitLabel(draft.packageUnit)}`}
                  value={draft.packSize}
                  onChangeText={(value) => update({ packSize: value })}
                  keyboardType="decimal-pad"
                  placeholder="Например, 1"
                  hint={
                    evaluation.packSizeInBase !== null
                      ? `Это ${formatQuantity(evaluation.packSizeInBase)} ${baseUnitLabel(
                          draft.unit,
                        )} — в этой же единице считается себестоимость.`
                      : `Сколько ${unitLabel(draft.packageUnit)} в упаковке.`
                  }
                  error={fieldError('packSize') ?? fieldError('packageUnit')}
                />
              </Card>

              <Card muted>
                <Text style={styles.blockTitle}>Цена за единицу (справочно)</Text>
                {priceUnderstood ? (
                  <View style={styles.pricePreview}>
                    <Text style={styles.pricePreviewLabel}>
                      Цена за 1 {baseUnitLabel(draft.unit)} (справочно)
                    </Text>
                    <MoneyText value={evaluation.baseUnitPrice} size="title" />
                  </View>
                ) : (
                  <Text style={styles.text}>
                    Пока не рассчитать: заполните цену упаковки и размер больше нуля.
                  </Text>
                )}
                <Text style={styles.hint}>
                  Себестоимость рецепта считается по цене упаковки и размеру фасовки. Цена за грамм
                  (миллилитр, штуку) — только для ориентира: например, 110 ₽ за упаковку 1 кг — это
                  около 0,11 ₽ за грамм. При изменении цены карточка ингредиента предупредит, какие
                  рецепты затронуты.
                </Text>
              </Card>

              <Card>
                <Field
                  label="Поставщик"
                  value={draft.supplier}
                  onChangeText={(value) => update({ supplier: value })}
                  placeholder="Например, «Магазин у дома» или контакт"
                  hint="Необязательно: заметка, где вы это покупаете."
                />
              </Card>

              <Button
                title={ingredientId === null ? 'Добавить в справочник' : 'Сохранить'}
                onPress={() => void save()}
                loading={busy}
                fullWidth
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    keyboard: { flex: 1 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.sm },
    backButton: { minHeight: hitSlopSize, justifyContent: 'center', alignItems: 'flex-start' },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    text: { fontSize: fontSize.body, lineHeight: 22, color: theme.palette.cocoa700 },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    group: { gap: spacing.sm },
    groupLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    hint: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    pricePreview: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    pricePreviewLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });
