import { FlashList } from '@shopify/flash-list';
import { router, useSitemap, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { OrderFilters, OrderSummary } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { ORDER_STATUS_LABELS, isOrderStatus, type OrderStatus } from '@/domain/orderStatus';
import { OrderListCard } from '@/features/orders/components/OrderListCard';
import { PeriodPickerSheet } from '@/features/orders/components/PeriodPickerSheet';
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
import { formatDateDots, type DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Menu, type MenuAnchor, type MenuOption } from '@/ui/Menu';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Заказы» — пункт 3 плана и §5 `plans/STAGE-2-ORDERS.md`.
 *
 * Список всех заказов с фильтрами по статусу и включительному периоду дат
 * выдачи; строки идут **от более ранней даты к более поздней**. По умолчанию
 * панель показывает «В работе» без границ периода.
 *
 * ПЕРЕСМОТР (правка №12, EDIT-17 §2/§3 + визуальный гейт, Правило 8). Правка
 * приняла вариант A (ряд чипов статусов + два поля дат). На приёмке заказчик
 * попросил другую подачу: слева — статус компактным **выпадающим меню**, которое
 * раскрывается под элементом и рисуется поверх блоков ([`Menu`](../../src/ui/Menu.tsx:1));
 * справа — слово **«Период»** без рамок и фона (простая ссылка) на одной строке
 * со статусом; выбранные даты показываются **строкой ниже**. Календарь периода
 * открывается листом с двумя вкладками «Начало»/«Конец»
 * ([`PeriodPickerSheet`](../../src/features/orders/components/PeriodPickerSheet.tsx:1)).
 * Поле поиска по клиенту удалено как дублирующее. Модель не изменилась: вкладки
 * пишут те же `dueFrom`/`dueTo`, согласованность проверяет прежний
 * [`periodError`](../../src/features/orders/ordersList.ts:134), правила фильтров
 * и состояние вкладки сохранены: [`ordersList`](../../src/features/orders/ordersList.ts:1),
 * [`ordersListState`](../../src/features/orders/ordersListState.ts:1).
 *
 * Данные берутся из общего кэша: первая страница — через [`useOrders`](../../src/features/orders/hooks.ts:145),
 * следующие — догрузкой по `page`, а строки склеиваются по порядку страниц,
 * который вернул репозиторий (по 50 записей). Деньги не считаются на экране:
 * строка показывает готовый доменный баланс (§7), формула остатка одна.
 */

const ORDER_DETAIL_ROUTE = '/order/[id]';
const NEW_ORDER_ROUTE = '/order/new';
/** Значение пункта «Все статусы» в меню: пустой набор означает «без фильтра». */
const ALL_STATUSES = 'all';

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
      return 'Параметры фильтра отклонены. Проверьте период.';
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

/**
 * Подпись статуса в компактном элементе панели.
 *
 * Пустой набор статусов — это «Все»: фильтра по статусу нет
 * ([`selectAllStatuses`](../../src/features/orders/ordersList.ts:90)). Один
 * статус показывается своим названием, несколько — перечислением в доменном
 * порядке, как их хранит состояние.
 */
function statusFilterLabel(statuses: readonly OrderStatus[]): string {
  if (statuses.length === 0) return 'Все';
  return statuses.map((status) => ORDER_STATUS_LABELS[status]).join(', ');
}

/**
 * Подпись выбранного периода для строки под статусом.
 *
 * Пока границы не заданы, строки нет — на экране остаётся только слово
 * «Период» (визуальный гейт). Точечный формат `дд.мм.гггг` совпадает с полями
 * дат в остальных формах.
 */
function periodValueLabel(from: DateOnly | '', to: DateOnly | ''): string {
  if (from !== '' && to !== '') return `${formatDateDots(from)} — ${formatDateDots(to)}`;
  if (from !== '') return `с ${formatDateDots(from)}`;
  if (to !== '') return `по ${formatDateDots(to)}`;
  return '';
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
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили панели — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  /*
    ПЕРЕСМОТР (правка №19, EDIT-24, визуальный гейт). Это ТАБ-экран: нижний inset
    уже учтён таб-баром (`(tabs)/_layout.tsx`), поэтому нижний край в `edges` и
    прибавка `insets.bottom` к FAB не нужны — иначе отступ удваивается.
  */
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
  const selectAllStatus = useOrdersListState((state) => state.selectAllStatus);
  const setDueFrom = useOrdersListState((state) => state.setDueFrom);
  const setDueTo = useOrdersListState((state) => state.setDueTo);
  const reset = useOrdersListState((state) => state.reset);

  // Меню статусов: раскрывается под кнопкой поверх блоков (§3 п. 1, визуальный
  // гейт). Координаты якоря берём у вёрстки, поэтому список не привязан к вставкам.
  const menuTriggerRef = useRef<ComponentRef<typeof View>>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);

  const openStatusMenu = () => {
    const node = menuTriggerRef.current;
    if (node === null) return;
    node.measureInWindow((x, y, width, height) => {
      setMenuAnchor({ x, y, width, height });
      setStatusMenuOpen(true);
    });
  };

  const statusOptions: MenuOption[] = useMemo(
    () => [
      { value: ALL_STATUSES, label: 'Все статусы' },
      ...FILTER_STATUSES.map((status) => ({ value: status, label: ORDER_STATUS_LABELS[status] })),
    ],
    [],
  );

  /** Одиночный выбор переключает статус; «Все статусы» снимает фильтр. */
  const handleStatusSelect = (value: string) => {
    if (value === ALL_STATUSES) selectAllStatus();
    else if (isOrderStatus(value)) toggleStatus(value);
    setStatusMenuOpen(false);
  };

  /** Границы периода сохраняются прежними сеттерами: своей модели не заводим. */
  const handlePeriodConfirm = (nextFrom: DateOnly | '', nextTo: DateOnly | '') => {
    setDueFrom(nextFrom);
    setDueTo(nextTo);
  };

  const handleReset = () => {
    setStatusMenuOpen(false);
    setPeriodOpen(false);
    reset();
  };

  const rangeError = periodError(dueFrom, dueTo);
  const periodInvalid = rangeError !== null;
  const periodValue = periodValueLabel(dueFrom, dueTo);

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
  // с первой страницы, а панель фильтров остаётся на месте.
  const signature = ordersQueryKey(baseFilters);
  const filtersActive = hasActiveFilters(effectiveValues);
  const showReset = hasActiveFilters({
    statuses,
    dueFrom: dueFrom.trim(),
    dueTo: dueTo.trim(),
    query,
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

        <View style={styles.filtersRow}>
          <View ref={menuTriggerRef} collapsable={false} style={styles.statusField}>
            <Chip
              label={statusFilterLabel(statuses)}
              selected={statuses.length > 0}
              accessibilityLabel={`Статус заказов: ${statusFilterLabel(statuses)}`}
              accessibilityHint="Открыть список статусов заказов"
              onPress={openStatusMenu}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              periodValue === '' ? 'Период не задан' : `Период: ${periodValue}`
            }
            accessibilityHint="Выбрать начало и конец периода в календаре"
            hitSlop={hitSlopSize / 4}
            onPress={() => setPeriodOpen(true)}
            style={({ pressed }) => [styles.periodLink, pressed && styles.periodLinkPressed]}
          >
            <Text style={styles.periodLinkLabel}>Период</Text>
          </Pressable>
        </View>
        {periodValue !== '' ? <Text style={styles.periodValue}>{periodValue}</Text> : null}
        {rangeError !== null ? (
          <Text accessibilityRole="alert" style={styles.filterError}>
            {rangeError}
          </Text>
        ) : null}
      </View>

      {/* Выпадающее меню статусов: «Все статусы» снимает фильтр, остальные переключаются. */}
      <Menu
        visible={statusMenuOpen}
        title="Статус заказов"
        options={statusOptions}
        isSelected={(value) =>
          value === ALL_STATUSES ? statuses.length === 0 : statuses.includes(value as OrderStatus)
        }
        onSelect={handleStatusSelect}
        onClose={() => setStatusMenuOpen(false)}
        anchor={menuAnchor}
      />

      {/* Период: календарь с вкладками «Начало»/«Конец» пишет те же dueFrom/dueTo. */}
      <PeriodPickerSheet
        visible={periodOpen}
        from={dueFrom}
        to={dueTo}
        onClose={() => setPeriodOpen(false)}
        onConfirm={handlePeriodConfirm}
      />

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
            description="Измените статус или период либо сбросьте фильтры."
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

/** Строка списка: подписка на готовый баланс по ID, деньги не пересчитываются. */
function OrderRow({ order, onPress }: { order: OrderSummary; onPress?: (id: string) => void }) {
  const balance = useOrderBalance(order.id);
  if (balance === undefined) return null;
  return <OrderListCard order={order} balance={balance} context="orders" onPress={onPress} />;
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
    /**
     * Панель фильтров в одну строку (визуальный гейт): слева статус-чип, справа
     * текстовая ссылка «Период» (без рамок и фона). Даты периода показываются
     * отдельной строкой ниже, а не внутри ссылки.
     */
    filtersRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'nowrap',
      gap: spacing.sm,
    },
    statusField: { flexShrink: 1, minWidth: 0 },
    periodLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
    periodLinkPressed: { opacity: 0.6 },
    periodLinkLabel: { color: theme.palette.cocoa500, fontSize: fontSize.body, fontWeight: '600' },
    periodValue: { color: theme.palette.cocoa700, fontSize: fontSize.small },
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
    /** Таб-экран: нижний inset уже учтён таб-баром (EDIT-24, визуальный гейт). */
    fab: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg },
  });
