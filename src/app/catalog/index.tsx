import { FlashList } from '@shopify/flash-list';
import { router, useFocusEffect, useSitemap, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { CatalogFilters, CatalogSort, CatalogStatus } from '@/data/repositories/products';
import { catalogReadError } from '@/features/catalog/catalogMessages';
import {
  CATALOG_SORT_OPTIONS,
  CATALOG_STATUS_OPTIONS,
  DEFAULT_CATALOG_FILTERS,
  catalogSortLabel,
  hasActiveCatalogFilters,
  productsCountLabel,
} from '@/features/catalog/catalogList';
import { ProductListItem } from '@/features/catalog/components/ProductListItem';
import { useCatalogCategories, useCatalogProducts } from '@/features/catalog/hooks';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Каталог» — §7 `plans/STAGE-3-CLIENTS.md`.
 *
 * Список изделий с поиском, фильтром по статусу (действующие / архив / все) и
 * категории, а также с выбором порядка. Фильтрацию и сортировку выполняет
 * репозиторий: он один знает про архивную колонку, поиск по кириллице и
 * правила порядка, поэтому экран передаёт условия в кэш, а не пересчитывает
 * выборку в JS.
 *
 * Строка показывает фото (если оно задано), название, категорию и цену через
 * [`MoneyText`](../../ui/MoneyText.tsx): деньги приходят готовыми копейками.
 * Архивные изделия визуально отличаются приглушённой карточкой и пометкой.
 *
 * Пустое состояние всегда объясняет следующий шаг и даёт кнопку: «добавить
 * изделие», «сбросить фильтры» или «показать действующие».
 *
 * На web без доступного SQLite показываем честное «данные недоступны».
 */

const PRODUCT_DETAIL_ROUTE = '/catalog/[id]';
const NEW_PRODUCT_ROUTE = '/catalog/new';
/** Управление категориями — соседний маршрут стека каталога (§8.2 EDIT-10). */
const CATEGORIES_ROUTE = '/catalog/categories';
const SEARCH_DEBOUNCE_MS = 300;

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы не вести на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function CatalogScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Каталог
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <CatalogContent />;
}

function CatalogContent() {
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
  const canOpen = hasRoute(sitemap, PRODUCT_DETAIL_ROUTE);
  const canCreate = hasRoute(sitemap, NEW_PRODUCT_ROUTE);
  const canOpenCategories = hasRoute(sitemap, CATEGORIES_ROUTE);

  // Поле поиска живёт в локальном состоянии, а в кэш строка попадает с
  // задержкой: список не перечитывается на каждую букву, но ввод не «лагает».
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<CatalogStatus>(DEFAULT_CATALOG_FILTERS.status ?? 'active');
  const [sort, setSort] = useState<CatalogSort>(DEFAULT_CATALOG_FILTERS.sort ?? 'name_asc');
  const [category, setCategory] = useState('');
  const [sortOpen, setSortOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(debounceRef.current), []);

  const handleQueryChange = (text: string) => {
    setQueryInput(text);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(text), SEARCH_DEBOUNCE_MS);
  };

  const filters = useMemo<CatalogFilters>(
    () => ({ status, sort, category: category === '' ? undefined : category, query }),
    [category, query, sort, status],
  );

  const { rows, settled, isStale, isError, error, reload } = useCatalogProducts(filters);
  const { categories } = useCatalogCategories();

  /*
    ПЕРЕСМОТР (правка №3, EDIT-25 §4.1). Страховка от внешних изменений
    справочника изделий (быстрое создание в мастере заказа и любые будущие
    пути записи): при возврате фокуса перечитываем активную выборку.

    Первый фокус (вход на экран) пропускаем: первичное чтение уже выполняет
    эффект монтирования `useCatalogProducts()`, иначе был бы дублирующий
    запрос. Свежий `reload` берём из ref, чтобы подписка на фокус не
    перезапускалась при смене фильтров (иначе смена фильтра дала бы лишнее
    чтение поверх штатной загрузки по ключу).
  */
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);
  const skippedFirstFocusRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!skippedFirstFocusRef.current) {
        skippedFirstFocusRef.current = true;
        return;
      }
      void reloadRef.current();
    }, []),
  );

  const openProduct = (id: string) => {
    if (canOpen) router.push({ pathname: PRODUCT_DETAIL_ROUTE, params: { id } } as Href);
  };
  const createProduct = () => {
    if (canCreate) router.push(NEW_PRODUCT_ROUTE as Href);
  };

  /** Выход из каталога. Кнопка нужна, чтобы не полагаться только на системный «назад». */
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const resetFilters = () => {
    clearTimeout(debounceRef.current);
    setQueryInput('');
    setQuery('');
    setStatus(DEFAULT_CATALOG_FILTERS.status ?? 'active');
    setSort(DEFAULT_CATALOG_FILTERS.sort ?? 'name_asc');
    setCategory('');
  };

  const filtersActive = hasActiveCatalogFilters({ status, sort, category, query: queryInput });
  const showInitialLoading = !settled && rows.length === 0 && !isError;
  const isUpdating = isStale && rows.length > 0;
  const searching = query.trim() !== '';

  // ПЕРЕСМОТР (правка №19, EDIT-24 §3.3). Нижний край в `edges` не задаётся:
  // единственный нижний элемент — absolute-FAB, он учитывает inset сам
  // (`bottom: spacing.lg + insets.bottom`); `'bottom'` в `edges` сдвинул бы
  // padding-контейнер и дал FAB двойной отступ.
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.panel}>
        {/*
          §3.2 (EDIT-18, визуальный гейт): «Ингредиенты» убраны из каталога и
          перенесены на экран «Сегодня». Здесь остаётся «Назад».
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
            Каталог
          </Text>
          <View style={styles.titleActions}>
            {canOpenCategories ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Открыть управление категориями каталога"
                hitSlop={8}
                onPress={() => router.push(CATEGORIES_ROUTE as Href)}
              >
                <Text style={styles.headerLink}>Категории</Text>
              </Pressable>
            ) : null}
            {filtersActive ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Сбросить фильтры каталога"
                hitSlop={8}
                onPress={resetFilters}
              >
                <Text style={styles.reset}>Сбросить</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <TextInput
          accessibilityLabel="Поиск изделия по названию, категории или описанию"
          placeholder="Поиск: название, категория, описание"
          placeholderTextColor={theme.palette.textMuted}
          value={queryInput}
          onChangeText={handleQueryChange}
          style={styles.input}
          autoCapitalize="none"
          returnKeyType="search"
        />

        <View style={styles.chips}>
          {CATALOG_STATUS_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={status === option.value}
              accessibilityHint="Показать изделия с этим признаком"
              onPress={() => setStatus(option.value)}
            />
          ))}
        </View>

        <View style={styles.chips}>
          <Chip
            label={`Порядок: ${catalogSortLabel(sort)}`}
            accessibilityHint="Выбрать порядок изделий в списке"
            onPress={() => setSortOpen(true)}
          />
          <Chip
            label={category === '' ? 'Все категории' : `Категория: ${category}`}
            selected={category !== ''}
            accessibilityHint="Ограничить список одной категорией"
            onPress={() => setCategoryOpen(true)}
          />
        </View>
      </View>

      <FlashList
        style={styles.body}
        data={showInitialLoading || isError ? [] : rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={ProductSeparator}
        renderItem={({ item }) => (
          <ProductListItem product={item} onPress={canOpen ? openProduct : undefined} />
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
              <Text style={styles.stateText}>Загружаем каталог…</Text>
            </View>
          ) : isError ? (
            <Card muted style={styles.stateCard}>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось загрузить каталог
              </Text>
              <Text style={styles.stateText}>{catalogReadError(error)}</Text>
              <Button
                title="Повторить загрузку"
                variant="secondary"
                onPress={() => void reload()}
              />
            </Card>
          ) : filteringEmpty(status, searching, category) ? (
            <EmptyState
              title={status === 'archived' ? 'В архиве пусто' : 'Ничего не нашли'}
              description={
                status === 'archived'
                  ? 'Здесь появятся изделия, убранные в архив. Вернуть их можно из карточки изделия.'
                  : 'Проверьте название, категорию или описание либо сбросьте фильтры. Можно добавить новое изделие.'
              }
              actionTitle={status === 'archived' ? 'Показать действующие' : 'Сбросить фильтры'}
              onAction={status === 'archived' ? () => setStatus('active') : resetFilters}
            />
          ) : (
            <EmptyState
              title="Каталог пуст"
              description={
                canCreate
                  ? 'Добавьте изделие с ценой и фото — в мастере заказа оно станет подсказкой.'
                  : 'Изделия появятся здесь, когда вы добавите первое.'
              }
              actionTitle={canCreate ? 'Добавить изделие' : undefined}
              onAction={canCreate ? createProduct : undefined}
            />
          )
        }
        ListFooterComponent={
          rows.length > 0 ? (
            <Text style={styles.footerText}>{productsCountLabel(rows.length)}</Text>
          ) : null
        }
      />

      {canCreate ? (
        <View style={[styles.fab, { bottom: spacing.lg + insets.bottom }]}>
          <Button title="Добавить изделие" fullWidth onPress={createProduct} />
        </View>
      ) : null}

      <Sheet visible={sortOpen} title="Порядок изделий" onClose={() => setSortOpen(false)}>
        <View style={styles.sheetList}>
          {CATALOG_SORT_OPTIONS.map((option) => (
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

      {/*
        Лист не прокручивается сам: список категорий скроллится собственным
        `ScrollView` с ограничением высоты. Иначе вложенные прокрутки мешали бы
        друг другу, а заголовок листа уезжал бы вместе со списком.
      */}
      <Sheet
        visible={categoryOpen}
        title="Категория"
        onClose={() => setCategoryOpen(false)}
        scrollable={false}
      >
        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetList}
          keyboardShouldPersistTaps="handled"
        >
          <SheetOption
            label="Все категории"
            selected={category === ''}
            onPress={() => {
              setCategory('');
              setCategoryOpen(false);
            }}
          />
          {categories.length === 0 ? (
            <Text style={styles.sheetEmpty}>
              Категорий пока нет: заполните поле «Категория» у изделий — значения появятся здесь.
            </Text>
          ) : (
            categories.map((item) => (
              <SheetOption
                key={item}
                label={item}
                selected={category === item}
                onPress={() => {
                  setCategory(item);
                  setCategoryOpen(false);
                }}
              />
            ))
          )}
        </ScrollView>
      </Sheet>
    </SafeAreaView>
  );
}

/**
 * Пустой результат из-за условий отбора, а не из-за отсутствия данных.
 *
 * Различие важно для подсказки: «ничего не нашли» предлагает сбросить фильтры,
 * а «каталог пуст» — добавить первое изделие.
 */
function filteringEmpty(status: CatalogStatus, searching: boolean, category: string): boolean {
  return searching || category !== '' || status === 'archived';
}

/** Промежуток между карточками: списку нужен воздух. */
function ProductSeparator() {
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
    headerLink: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.caramel },
    titleActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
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
    sheetScroll: { maxHeight: 360 },
    sheetEmpty: { fontSize: fontSize.body, lineHeight: 22, color: theme.palette.textMuted },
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
