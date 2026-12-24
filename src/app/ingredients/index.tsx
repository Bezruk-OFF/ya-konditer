import { FlashList } from '@shopify/flash-list';
import { router, useSitemap, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type {
  IngredientFilters,
  IngredientSort,
  IngredientStatus,
} from '@/data/repositories/ingredients';
import {
  INGREDIENT_SORT_OPTIONS,
  INGREDIENT_STATUS_OPTIONS,
  hasActiveIngredientFilters,
  ingredientSortLabel,
  ingredientsCountLabel,
} from '@/features/recipes/ingredientLabels';
import { IngredientListItem } from '@/features/recipes/components/IngredientListItem';
import { useIngredientList } from '@/features/recipes/hooks';
import { recipesReadError } from '@/features/recipes/recipesMessages';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Ингредиенты» — справочник (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Список ингредиентов с поиском, фильтром по статусу (действующие / архив / все)
 * и выбором порядка. Фильтрацию и сортировку выполняет репозиторий: он один
 * знает про архивную колонку, поиск по кириллице и правила порядка, поэтому
 * экран передаёт условия в кэш, а не пересчитывает выборку в JS.
 *
 * Строка показывает цену за базовую единицу и фасовку, из которой она получена:
 * «за 1 г» без пояснения не даёт понять, сходится ли цена. Архивные ингредиенты
 * визуально отличаются приглушённой карточкой и пометкой.
 *
 * Пустое состояние всегда объясняет следующий шаг и даёт кнопку: «добавить
 * ингредиент», «сбросить фильтры» или «показать действующие».
 */

const DETAIL_ROUTE = '/ingredients/[id]';
const NEW_ROUTE = '/ingredients/new';
const SEARCH_DEBOUNCE_MS = 300;

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы не вести на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function IngredientsScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Ингредиенты
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <IngredientsContent />;
}

function IngredientsContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и подсказка поиска — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  /*
    ПЕРЕСМОТР (правка №19, EDIT-24 §3.3). FAB позиционируется от низа окна, поэтому
    нижний inset прибавляется к `bottom` вручную (единый приём — `edges` для
    элементов в потоке, `useSafeAreaInsets().bottom` для absolute-элементов).
  */
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const sitemap = useSitemap();
  const canOpen = hasRoute(sitemap, DETAIL_ROUTE);
  const canCreate = hasRoute(sitemap, NEW_ROUTE);

  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<IngredientStatus>('active');
  const [sort, setSort] = useState<IngredientSort>('name_asc');
  const [sortOpen, setSortOpen] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(debounceRef.current), []);

  const handleQueryChange = (text: string) => {
    setQueryInput(text);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(text), SEARCH_DEBOUNCE_MS);
  };

  const filters = useMemo<IngredientFilters>(
    () => ({ status, sort, query }),
    [query, sort, status],
  );

  const { rows, settled, isStale, isError, error, reload } = useIngredientList(filters);

  /** Выход из справочника. Кнопка нужна, чтобы не полагаться только на системный «назад». */
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const openIngredient = (id: string) => {
    if (canOpen) router.push({ pathname: DETAIL_ROUTE, params: { id } } as Href);
  };
  const createIngredient = () => {
    if (canCreate) router.push(NEW_ROUTE as Href);
  };

  const resetFilters = () => {
    clearTimeout(debounceRef.current);
    setQueryInput('');
    setQuery('');
    setStatus('active');
    setSort('name_asc');
  };

  const filtersActive = hasActiveIngredientFilters({ status, sort, query: queryInput });
  const showInitialLoading = !settled && rows.length === 0 && !isError;
  const isUpdating = isStale && rows.length > 0;
  const searching = query.trim() !== '';

  // ПЕРЕСМОТР (правка №19, EDIT-24 §3.3). Здесь нижний край в `edges` НЕ
  // добавляется: единственный нижний элемент — absolute-FAB, он учитывает
  // inset сам (`bottom: spacing.lg + insets.bottom`), а `'bottom'` в `edges`
  // дал бы ему двойной отступ.
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.panel}>
        {/*
          §3.2 (EDIT-18, визуальный гейт): «Назад» — отдельной строкой, заголовок
          «Ингредиенты» — строкой ниже. Так пожелал заказчик на проверке.
        */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Назад"
          hitSlop={8}
          onPress={goBack}
          style={styles.backButton}
        >
          <Text style={styles.back}>Назад</Text>
        </Pressable>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>
            Ингредиенты
          </Text>
          {filtersActive ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Сбросить фильтры справочника"
              hitSlop={8}
              onPress={resetFilters}
            >
              <Text style={styles.reset}>Сбросить</Text>
            </Pressable>
          ) : null}
        </View>

        <TextInput
          accessibilityLabel="Поиск ингредиента по названию или поставщику"
          placeholder="Поиск: название или поставщик"
          placeholderTextColor={theme.palette.textMuted}
          value={queryInput}
          onChangeText={handleQueryChange}
          style={styles.input}
          autoCapitalize="none"
          returnKeyType="search"
        />

        <View style={styles.chips}>
          {INGREDIENT_STATUS_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={status === option.value}
              accessibilityHint="Показать ингредиенты с этим признаком"
              onPress={() => setStatus(option.value)}
            />
          ))}
        </View>

        <View style={styles.chips}>
          <Chip
            label={`Порядок: ${ingredientSortLabel(sort)}`}
            accessibilityHint="Выбрать порядок ингредиентов в списке"
            onPress={() => setSortOpen(true)}
          />
        </View>
      </View>

      <FlashList
        style={styles.body}
        data={showInitialLoading || isError ? [] : rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={IngredientSeparator}
        renderItem={({ item }) => (
          <IngredientListItem ingredient={item} onPress={canOpen ? openIngredient : undefined} />
        )}
        ListHeaderComponent={
          isUpdating ? (
            <Text accessibilityLiveRegion="polite" style={styles.updating}>
              Обновляем список…
            </Text>
          ) : null
        }
        ListEmptyComponent={
          showInitialLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={theme.palette.cocoa500} />
              <Text style={styles.stateText}>Загружаем справочник…</Text>
            </View>
          ) : isError ? (
            <Card muted style={styles.stateCard}>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось загрузить справочник
              </Text>
              <Text style={styles.stateText}>{recipesReadError(error)}</Text>
              <Button
                title="Повторить загрузку"
                variant="secondary"
                onPress={() => void reload()}
              />
            </Card>
          ) : filteringEmpty(status, searching) ? (
            <EmptyState
              title={status === 'archived' ? 'В архиве пусто' : 'Ничего не нашли'}
              description={
                status === 'archived'
                  ? 'Здесь появятся ингредиенты, убранные в архив. Вернуть их можно из карточки.'
                  : 'Проверьте название или поставщика либо сбросьте фильтры. Можно добавить ингредиент.'
              }
              actionTitle={status === 'archived' ? 'Показать действующие' : 'Сбросить фильтры'}
              onAction={status === 'archived' ? () => setStatus('active') : resetFilters}
            />
          ) : (
            <EmptyState
              title="Справочник пуст"
              description={
                canCreate
                  ? 'Добавьте ингредиент с ценой и фасовкой — из них соберёте рецепт и увидите себестоимость.'
                  : 'Ингредиенты появятся здесь, когда вы добавите первый.'
              }
              actionTitle={canCreate ? 'Добавить ингредиент' : undefined}
              onAction={canCreate ? createIngredient : undefined}
            />
          )
        }
        ListFooterComponent={
          rows.length > 0 ? (
            <Text style={styles.footerText}>{ingredientsCountLabel(rows.length)}</Text>
          ) : null
        }
      />

      {canCreate ? (
        <View style={[styles.fab, { bottom: spacing.lg + insets.bottom }]}>
          <Button title="Добавить ингредиент" fullWidth onPress={createIngredient} />
        </View>
      ) : null}

      <Sheet visible={sortOpen} title="Порядок ингредиентов" onClose={() => setSortOpen(false)}>
        <View style={styles.sheetList}>
          {INGREDIENT_SORT_OPTIONS.map((option) => (
            <SheetOption
              key={option.value}
              label={option.label}
              selected={sort === option.value}
              onPress={() => {
                setSort(option.value);
                setSortOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}

/** Пустой результат из-за условий отбора, а не из-за отсутствия данных. */
function filteringEmpty(status: IngredientStatus, searching: boolean): boolean {
  return searching || status === 'archived';
}

/** Промежуток между карточками: списку нужен воздух. */
function IngredientSeparator() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
}

/** Строка выбора в листе: одна цель нажатия, заметное выбранное состояние. */
function SheetOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.sheetOption,
        selected && styles.sheetOptionSelected,
        pressed && styles.sheetOptionPressed,
      ]}
    >
      <Text style={[styles.sheetOptionLabel, selected && styles.sheetOptionLabelSelected]}>
        {label}
      </Text>
      {selected ? (
        <Text accessibilityElementsHidden style={styles.sheetOptionMark}>
          ✓
        </Text>
      ) : null}
    </Pressable>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    panel: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: { color: theme.palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    backButton: { minHeight: hitSlopSize, justifyContent: 'center', alignItems: 'flex-start' },
    reset: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    input: {
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.md,
      color: theme.palette.cocoa900,
      fontSize: fontSize.body,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    body: { flex: 1 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: 96, paddingTop: spacing.sm },
    updating: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      paddingBottom: spacing.sm,
    },
    centered: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
    stateCard: { gap: spacing.sm },
    stateText: { color: theme.palette.cocoa700, fontSize: fontSize.body, lineHeight: 22 },
    errorTitle: { color: theme.palette.danger, fontSize: fontSize.subtitle, fontWeight: '600' },
    separator: { height: spacing.sm },
    footerText: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      textAlign: 'center',
      paddingTop: spacing.md,
    },
    /** Правка №19 (EDIT-24 §3.3): `bottom` считается на месте с нижним inset. */
    fab: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg },
    sheetList: { gap: spacing.sm },
    sheetOption: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    sheetOptionSelected: {
      borderColor: theme.palette.caramel,
      backgroundColor: theme.palette.caramelSoft,
    },
    sheetOptionPressed: { opacity: 0.75 },
    sheetOptionLabel: { flexShrink: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
    sheetOptionLabelSelected: { fontWeight: '600' },
    sheetOptionMark: { fontSize: fontSize.body, color: theme.palette.cocoa700 },
  });
