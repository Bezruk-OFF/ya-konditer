import { FlashList } from '@shopify/flash-list';
import { router, useSitemap, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { OrderFilters, OrderSummary } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { ORDER_STATUS_LABELS } from '@/domain/orderStatus';
import { OrderListItem } from '@/features/orders/components/OrderListItem';
import { useOrdersStore } from '@/features/orders/CompositionProvider';
import { useOrderBalance, useOrders } from '@/features/orders/hooks';
import { ordersQueryKey } from '@/features/orders/keys';
import {
  FILTER_STATUSES,
  hasActiveFilters,
  periodError,
  toOrderFilters,
} from '@/features/orders/ordersList';
import { useOrdersListState } from '@/features/orders/ordersListState';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { DatePicker } from '@/ui/DatePicker';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Заказы» — пункт 3 плана и §5 `plans/STAGE-2-ORDERS.md`.
 *
 * Список всех заказов с фильтрами по статусу и включительному периоду дат
 * выдачи совместно с поиском по клиенту; строки идут **от более ранней даты
 * к более поздней**. По умолчанию — «Все»: без статуса, дат и поиска.
 *
 * Данные берутся из общего кэша: первая страница — через [`useOrders`](../../src/features/orders/hooks.ts:145),
 * следующие — догрузкой по `page`, а строки склеиваются по порядку страниц,
 * который вернул репозиторий (по 50 записей). Деньги не считаются на экране:
 * строка показывает готовый доменный баланс (§7), формула остатка одна.
 *
 * Чистая логика фильтров и состояния вкладки живёт в
 * [`ordersList`](../../src/features/orders/ordersList.ts:1) и
 * [`ordersListState`](../../src/features/orders/ordersListState.ts:1) — они
 * покрыты Node-тестами, а экран только соединяет их с интерфейсом.
 */

const ORDER_DETAIL_ROUTE = '/order/[id]';
const NEW_ORDER_ROUTE = '/order/new';
const SEARCH_DEBOUNCE_MS = 300;

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы не вести на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** Превращает ошибку чтения в понятный текст, различая её по коду. */
function readErrorDescription(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return 'Параметры фильтра отклонены. Проверьте период и поиск.';
    case 'not_found':
      return 'Записи исчезли. Повторите чтение.';
    case 'conflict':
      return 'Данные изменились в другом месте. Обновите список.';
    case 'needs_acknowledgement':
      return 'Требуется подтверждение — оно выполняется в карточке заказа.';
    case 'storage':
    default:
      return 'Локальная база не ответила. Повторите чтение.';
  }
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function OrdersScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Заказы
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <OrdersContent />;
}

function OrdersContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и подсказка поиска — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const sitemap = useSitemap();
  const canOpen = hasRoute(sitemap, ORDER_DETAIL_ROUTE);
  const canCreate = hasRoute(sitemap, NEW_ORDER_ROUTE);

  // Подписка на отдельные поля хранилища, а не на объект: значения примитивны
  // и меняются только по существу.
  const statuses = useOrdersListState((state) => state.statuses);
  const dueFrom = useOrdersListState((state) => state.dueFrom);
  const dueTo = useOrdersListState((state) => state.dueTo);
  const query = useOrdersListState((state) => state.query);
  const toggleStatus = useOrdersListState((state) => state.toggleStatus);
  const setDueFrom = useOrdersListState((state) => state.setDueFrom);
  const setDueTo = useOrdersListState((state) => state.setDueTo);
  const setQuery = useOrdersListState((state) => state.setQuery);
  const reset = useOrdersListState((state) => state.reset);

  // Поле поиска показываем из локального состояния, а в хранилище пишем с
  // задержкой: список не перечитывается на каждую букву, но ввод не «лагает».
  const [queryInput, setQueryInput] = useState(query);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  const handleQueryChange = (text: string) => {
    setQueryInput(text);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(text), SEARCH_DEBOUNCE_MS);
  };

  const handleReset = () => {
    clearTimeout(debounceRef.current);
    setQueryInput('');
    reset();
  };

  const rangeError = periodError(dueFrom, dueTo);
  const periodInvalid = rangeError !== null;

  // Некорректный период не применяется: показываем остальные фильтры и подсказку.
  const effectiveValues = useMemo(
    () =>
      periodInvalid
        ? { statuses, dueFrom: '', dueTo: '', query }
        : { statuses, dueFrom, dueTo, query },
    [periodInvalid, statuses, dueFrom, dueTo, query],
  );

  const baseFilters = useMemo(() => toOrderFilters(effectiveValues), [effectiveValues]);
  // Смена набора условий — новый ключ: тело списка перемонтируется и начинает
  // с первой страницы, а поле поиска остаётся в панели и не теряет фокус.
  const signature = ordersQueryKey(baseFilters);
  const filtersActive = hasActiveFilters(effectiveValues);
  const showReset = hasActiveFilters({
    statuses,
    dueFrom: dueFrom.trim(),
    dueTo: dueTo.trim(),
    query: queryInput,
  });

  const createOrder = () => {
    if (canCreate) router.push(NEW_ORDER_ROUTE as Href);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.panel}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>
            Заказы
          </Text>
          {showReset ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Сбросить фильтры"
              hitSlop={8}
              onPress={handleReset}
            >
              <Text style={styles.reset}>Сбросить</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.chips}>
          {FILTER_STATUSES.map((status) => (
            <StatusChip
              key={status}
              label={ORDER_STATUS_LABELS[status]}
              selected={statuses.includes(status)}
              onPress={() => toggleStatus(status)}
            />
          ))}
        </View>

        <View style={styles.periodRow}>
          <View style={styles.periodField}>
            <DatePicker
              label="Дата выдачи с"
              inlineLabel="с"
              labelHidden
              format="dots"
              value={dueFrom === '' ? null : dueFrom}
              onChange={setDueFrom}
            />
          </View>
          <View style={styles.periodField}>
            <DatePicker
              label="Дата выдачи по"
              inlineLabel="по"
              labelHidden
              format="dots"
              value={dueTo === '' ? null : dueTo}
              onChange={setDueTo}
            />
          </View>
        </View>
        {rangeError !== null ? (
          <Text accessibilityRole="alert" style={styles.filterError}>
            {rangeError}
          </Text>
        ) : null}

        <TextInput
          accessibilityLabel="Поиск по клиенту"
          placeholder="Поиск: имя или телефон"
          placeholderTextColor={theme.palette.textMuted}
          value={queryInput}
          onChangeText={handleQueryChange}
          style={styles.input}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>

      <OrdersListBody
        key={signature}
        baseFilters={baseFilters}
        filtersActive={filtersActive}
        canOpen={canOpen}
        canCreate={canCreate}
        onCreate={createOrder}
        onReset={handleReset}
      />

      {canCreate ? (
        <View style={styles.fab}>
          <Button title="Новый заказ" fullWidth onPress={createOrder} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** Тело списка: состояние страниц и догрузка. Перемонтируется на смену фильтров. */
function OrdersListBody({
  baseFilters,
  filtersActive,
  canOpen,
  canCreate,
  onCreate,
  onReset,
}: {
  baseFilters: OrderFilters;
  filtersActive: boolean;
  canOpen: boolean;
  canCreate: boolean;
  onCreate: () => void;
  onReset: () => void;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const api = useOrdersStore();
  const page1Filters = useMemo(() => ({ ...baseFilters, page: 1 }), [baseFilters]);
  const page1Key = ordersQueryKey(page1Filters);

  const { isLoading, isStale, isError, error, reload } = useOrders(page1Filters);

  const [loadedPages, setLoadedPages] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);

  // После мутации выборка устаревает: §4 требует начать с первой страницы.
  // Здесь только вызов стора — состояние React не трогаем.
  useEffect(() => {
    if (!isStale) return;
    void api.loadOrders(page1Filters, { force: true });
  }, [api, isStale, page1Filters]);

  const pages = useStore(api, (state) => state.pages);
  const summaries = useStore(api, (state) => state.summaries);
  const status = useStore(api, (state) => state.queries[page1Key]?.status);

  // Склейка страниц в порядке, который задал репозиторий: сортировка стабильна,
  // поэтому конкатенация сохраняет общий порядок «от ранней даты к поздней».
  const rows = useMemo(() => {
    const combined: OrderSummary[] = [];
    for (let page = 1; page <= loadedPages; page += 1) {
      const ids = pages[ordersQueryKey({ ...baseFilters, page })] ?? [];
      for (const id of ids) {
        const row = summaries[id];
        if (row !== undefined) combined.push(row);
      }
    }
    return combined;
  }, [pages, summaries, loadedPages, baseFilters]);

  const lastPageKey = ordersQueryKey({ ...baseFilters, page: loadedPages });
  const hasMore = useStore(api, (state) => state.hasMore[lastPageKey] === true);

  const loadMore = async () => {
    if (loadingMore) return;
    const next = loadedPages + 1;
    const nextFilters = { ...baseFilters, page: next };
    setLoadingMore(true);
    setMoreError(null);
    await api.loadOrders(nextFilters);
    const meta = api.getState().queries[ordersQueryKey(nextFilters)];
    if (meta?.status === 'error') setMoreError(meta.error);
    else setLoadedPages(next);
    setLoadingMore(false);
  };

  const hasPage1 = pages[page1Key] !== undefined;
  const settled = status !== undefined && status !== 'loading';
  const showInitialLoading = !settled && !hasPage1;
  const isUpdating = hasPage1 && (isStale || isLoading);

  const openOrder = (id: string) => {
    if (canOpen) router.push({ pathname: ORDER_DETAIL_ROUTE, params: { id } } as Href);
  };

  return (
    <FlashList
      style={styles.body}
      data={showInitialLoading || isError ? [] : rows}
      keyExtractor={(order) => order.id}
      contentContainerStyle={styles.content}
      ItemSeparatorComponent={OrderSeparator}
      renderItem={({ item }) => <OrderRow order={item} onPress={canOpen ? openOrder : undefined} />}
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
            <Text style={styles.stateText}>Загружаем заказы…</Text>
          </View>
        ) : isError ? (
          <Card muted style={styles.stateCard}>
            <Text accessibilityRole="alert" style={styles.errorTitle}>
              Не удалось загрузить заказы
            </Text>
            <Text style={styles.stateText}>{readErrorDescription(error)}</Text>
            <Button title="Повторить загрузку" variant="secondary" onPress={() => void reload()} />
          </Card>
        ) : !filtersActive ? (
          <EmptyState
            title="Заказов пока нет"
            description={
              canCreate
                ? 'Создайте первый заказ — он появится в этом списке.'
                : 'Список появится, когда добавятся заказы.'
            }
            actionTitle={canCreate ? 'Новый заказ' : undefined}
            onAction={canCreate ? onCreate : undefined}
          />
        ) : (
          <EmptyState
            title="По фильтрам ничего не найдено"
            description="Измените статус, период или поиск либо сбросьте фильтры."
            actionTitle="Сбросить фильтры"
            onAction={onReset}
          />
        )
      }
      ListFooterComponent={
        rows.length > 0 ? (
          <View style={styles.footer}>
            {moreError !== null ? (
              <Card muted>
                <Text accessibilityRole="alert" style={styles.errorTitle}>
                  Не удалось догрузить
                </Text>
                <Text style={styles.stateText}>{readErrorDescription(moreError)}</Text>
              </Card>
            ) : null}
            {hasMore ? (
              <Button
                title={loadingMore ? 'Загружаем…' : 'Показать ещё'}
                variant="secondary"
                loading={loadingMore}
                onPress={() => void loadMore()}
                fullWidth
              />
            ) : (
              <Text style={styles.footerText}>Это все заказы по выбранным фильтрам.</Text>
            )}
          </View>
        ) : null
      }
    />
  );
}

/** Чип статуса: «Все» — пустой набор, остальные — переключаются по одному. */
function StatusChip({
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
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

/** Строка списка: подписка на готовый баланс по ID, деньги не пересчитываются. */
function OrderRow({ order, onPress }: { order: OrderSummary; onPress?: (id: string) => void }) {
  const balance = useOrderBalance(order.id);
  if (balance === undefined) return null;
  return <OrderListItem order={order} balance={balance} onPress={onPress} />;
}

function OrderSeparator() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    panel: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    body: { flex: 1 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: 96, paddingTop: spacing.sm },
    title: { color: theme.palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
    reset: { color: theme.palette.cocoa500, fontSize: fontSize.body, fontWeight: '600' },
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
    chip: {
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.pill,
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    chipSelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderColor: theme.palette.caramel,
    },
    chipLabel: { color: theme.palette.cocoa700, fontSize: fontSize.small, fontWeight: '600' },
    chipLabelSelected: { color: theme.palette.cocoa900 },
    periodRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    periodField: { flexGrow: 1, flexBasis: 128, minWidth: 0 },
    filterError: { color: theme.palette.danger, fontSize: fontSize.caption },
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
    footer: { gap: spacing.md, paddingTop: spacing.md },
    footerText: { color: theme.palette.textMuted, fontSize: fontSize.small, textAlign: 'center' },
    fab: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg },
  });
