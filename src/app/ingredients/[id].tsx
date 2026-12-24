import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { PriceImpact, PriceChangeInput } from '@/data/repositories/ingredients';
import { formatKopecks } from '@/domain/money';
import { baseUnitPriceKopecks } from '@/domain/units';
import { useRecipesStore } from '@/features/recipes/CompositionProvider';
import { PriceChangeSheet } from '@/features/recipes/components/PriceChangeSheet';
import { PriceEditor } from '@/features/recipes/components/PriceEditor';
import {
  useApplyPriceChange,
  useArchiveIngredient,
  useIngredient,
  useRestoreIngredient,
} from '@/features/recipes/hooks';
import { baseUnitLabel, formatQuantity } from '@/features/recipes/ingredientLabels';
import { recipesPriceChangeError, recipesReadError } from '@/features/recipes/recipesMessages';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Карточка ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Маршрут `/ingredients/:id`: данные берутся из кэша рецептов. Показывает цену
 * за базовую единицу с расшифровкой «цена фасовки ÷ размер фасовки» и переход
 * в редактирование.
 *
 * Ключевой сценарий — **смена цены с последствиями**. Если ингредиент входит
 * в активные рецепты, приложение сначала показывает диалог с обеими ценами и
 * перечнем затронутых рецептов ([`PriceChangeSheet`](../../features/recipes/components/PriceChangeSheet.tsx)).
 * Только после подтверждения вызывается [`applyPriceChange`](../../features/recipes/hooks.ts),
 * пересобирающий снимки строк рецептов одной транзакцией. Отмена оставляет
 * прежнюю цену. Снимки оформленных заказов не меняются (§6, §7).
 *
 * Порядок шагов сознательный: `priceImpact` — только чтение, оно не пишет
 * ингредиент; новая цена за базовую единицу считается тем же доменным
 * [`baseUnitPriceKopecks`](../../domain/units.ts), что и в репозитории, чтобы
 * в диалоге была ровно та цена, которая попадёт в базу.
 */

const EDIT_ROUTE = '/ingredients/edit';

/** Открытый диалог смены цены: последствия и новые значения для записи. */
interface PendingPriceChange {
  next: PriceChangeInput;
  impact: PriceImpact;
}

export default function IngredientScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Ингредиент
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <IngredientContent />;
}

function IngredientContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? null : params.id;

  const { ingredient, isLoading, isError, settled, error, reload } = useIngredient(id);
  const archive = useArchiveIngredient();
  const restore = useRestoreIngredient();
  const applyPrice = useApplyPriceChange();
  const store = useRecipesStore();

  const [pending, setPending] = useState<PendingPriceChange | null>(null);
  const [impactBusy, setImpactBusy] = useState(false);
  const [priceError, setPriceError] = useState<string | undefined>();
  const [editing, setEditing] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/ingredients');
  };

  const edit = () => {
    if (id !== null) router.push({ pathname: EDIT_ROUTE, params: { id } } as Href);
  };

  const confirmArchive = () => {
    if (id === null || ingredient === undefined) return;
    Alert.alert(
      'Убрать ингредиент в архив?',
      'Он исчезнет из подсказок рецепта, но состав уже сохранённых рецептов и снимки заказов сохранятся. Вернуть можно в любой момент.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Убрать в архив',
          style: 'destructive',
          onPress: () => {
            void archive.submit(id);
          },
        },
      ],
    );
  };

  const confirmRestore = () => {
    if (id === null) return;
    void restore.submit(id);
  };

  /**
   * Читает последствия смены цены и открывает диалог — без записи.
   * Пустой список затронутых рецептов тоже открывает диалог: кондитер видит,
   * что цена изменится, но история заказов останется прежней.
   */
  const openPriceChange = async (next: PriceChangeInput) => {
    if (id === null || impactBusy) return;
    setImpactBusy(true);
    setPriceError(undefined);
    try {
      const impact = await store.priceImpact(id, next);
      setPending({ next, impact });
      setEditing(false);
    } catch (caught) {
      const message = recipesPriceChangeError(caught);
      setPriceError(message);
      Alert.alert('Не удалось оценить последствия', message);
    } finally {
      setImpactBusy(false);
    }
  };

  /** Подтверждённая запись: ингредиент и снимки строк активных рецептов. */
  const confirmPriceChange = async () => {
    if (id === null || pending === null) return;
    try {
      await applyPrice.submit(id, pending.next);
      setPending(null);
      setPriceError(undefined);
    } catch (caught) {
      setPriceError(recipesPriceChangeError(caught));
    }
  };

  const notFound = id !== null && settled && !isError && ingredient === undefined;
  const showInitialLoading = ingredient === undefined && !notFound && !isError;
  const isUpdating = ingredient !== undefined && isLoading;

  if (id === null) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <EmptyState
            title="Ингредиент не выбран"
            description="Откройте справочник и нажмите на ингредиент, чтобы увидеть его карточку."
            actionTitle="К справочнику"
            onAction={() => router.replace('/ingredients')}
          />
        </View>
      </SafeAreaView>
    );
  }

  const newBaseUnitPrice =
    pending === null ? null : baseUnitPriceKopecks(pending.next.packPrice, pending.next.packSize);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {/*
          §3.1 (EDIT-18, визуальный гейт): заголовок «Ингредиент» убран из
          карточки — название видно по содержимому, дублировать не нужно.
          Остаётся «Назад».
        */}
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Назад"
            hitSlop={8}
            onPress={goBack}
            style={styles.backButton}
          >
            <Text style={styles.back}>Назад</Text>
          </Pressable>
        </View>

        {isUpdating ? (
          <Text accessibilityLiveRegion="polite" style={styles.updating}>
            Обновляем карточку…
          </Text>
        ) : null}

        {showInitialLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Загружаем ингредиент…</Text>
          </View>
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
            onAction={goBack}
          />
        ) : ingredient !== undefined ? (
          <>
            <Card muted={ingredient.archived}>
              <Text style={styles.name}>{ingredient.name}</Text>
              <Text style={styles.pack}>
                Фасовка: {formatQuantity(ingredient.packSize)} {baseUnitLabel(ingredient.unit)} за{' '}
                {formatKopecks(ingredient.packPrice)}
              </Text>

              <View style={styles.priceRow}>
                <Text style={styles.priceLabel}>
                  Цена за 1 {baseUnitLabel(ingredient.unit)} (справочно)
                </Text>
                <MoneyText value={ingredient.baseUnitPrice} size="title" />
              </View>

              {ingredient.archived ? (
                <View style={styles.archiveBadge}>
                  <Text style={styles.archiveLabel}>В архиве</Text>
                </View>
              ) : null}

              {ingredient.supplier !== null && ingredient.supplier.trim() !== '' ? (
                <Text style={styles.supplier}>Поставщик: {ingredient.supplier}</Text>
              ) : null}
            </Card>

            <Card>
              <Text style={styles.blockTitle}>Изменить цену</Text>
              <Text style={styles.text}>
                Себестоимость рецептов считается по цене упаковки и размеру фасовки. Изменение цены
                не тронет уже оформленные заказы, но повлияет на рецепты и будущие заказы.
              </Text>

              {!editing ? (
                <Button
                  title="Изменить цену"
                  variant="secondary"
                  onPress={() => setEditing(true)}
                  disabled={ingredient.archived}
                  fullWidth
                  style={styles.inlineAction}
                />
              ) : (
                <PriceEditor
                  unit={ingredient.unit}
                  initialPackPrice={ingredient.packPrice}
                  initialPackSize={ingredient.packSize}
                  busy={impactBusy}
                  onCancel={() => setEditing(false)}
                  onSubmit={(next) => void openPriceChange(next)}
                />
              )}
            </Card>

            <View style={styles.actions}>
              <Button
                title="Редактировать"
                variant="secondary"
                onPress={edit}
                disabled={archive.busy || restore.busy}
                fullWidth
              />
              {ingredient.archived ? (
                <Button
                  title="Вернуть из архива"
                  onPress={confirmRestore}
                  disabled={restore.busy}
                  loading={restore.busy}
                  fullWidth
                />
              ) : (
                <Button
                  title="Убрать в архив"
                  variant="danger"
                  onPress={confirmArchive}
                  disabled={archive.busy}
                  fullWidth
                />
              )}
            </View>
          </>
        ) : null}
      </ScrollView>

      {pending !== null && ingredient !== undefined && newBaseUnitPrice !== null ? (
        <PriceChangeSheet
          visible
          ingredientName={ingredient.name}
          unit={ingredient.unit}
          oldBaseUnitPrice={ingredient.baseUnitPrice}
          newBaseUnitPrice={newBaseUnitPrice}
          impact={pending.impact.recipes}
          busy={applyPrice.busy}
          error={priceError}
          onConfirm={() => void confirmPriceChange()}
          onCancel={() => {
            setPending(null);
            setPriceError(undefined);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.sm },
    backButton: { minHeight: hitSlopSize, justifyContent: 'center', alignItems: 'flex-start' },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    updating: { fontSize: fontSize.small, color: theme.palette.textMuted },
    centered: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted },
    name: { fontSize: fontSize.title, fontWeight: '700', color: theme.palette.cocoa900 },
    pack: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.cocoa700 },
    priceRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    priceLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
    supplier: { marginTop: spacing.sm, fontSize: fontSize.small, color: theme.palette.textMuted },
    archiveBadge: {
      alignSelf: 'flex-start',
      marginTop: spacing.md,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      backgroundColor: theme.palette.surface,
      borderWidth: 1,
      borderColor: theme.palette.border,
    },
    archiveLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.textMuted },
    blockTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    text: {
      marginTop: spacing.xs,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
    inlineAction: { marginTop: spacing.md },
    actions: { gap: spacing.sm },
  });
