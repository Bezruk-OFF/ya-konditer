import { FlashList } from '@shopify/flash-list';
import { router, useFocusEffect, useSitemap, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { OrderSummary } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import {
  projectSignificantDatesToRange,
  significantDateEventsForDay,
} from '@/features/clients/calendarSignificantDates';
import type { SignificantDateEvent } from '@/features/clients/calendarSignificantDates';
import { CalendarSignificantDates } from '@/features/clients/components/CalendarSignificantDates';
import { useCalendarSignificantDates } from '@/features/clients/hooks';
import {
  buildCalendarWeeks,
  CALENDAR_LOAD_LABELS,
  calendarWeekBounds,
  groupCalendarOrders,
  wheelToday,
} from '@/features/orders/calendar';
import { useCalendarState } from '@/features/orders/calendarState';
import { CalendarMonth } from '@/features/orders/components/CalendarMonth';
import { TodayOrderRow } from '@/features/orders/components/TodayOrderRow';
import { useOrdersStore } from '@/features/orders/CompositionProvider';
import {
  useCalendarOrders,
  useOrderBalance,
  useSetting,
  useSettings,
  useToday,
} from '@/features/orders/hooks';
import { calendarQueryKey } from '@/features/orders/keys';
import { formatDateWithWeekday } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, hitSlopSize, palette, spacing } from '@/ui/theme';
import { WheelDatePicker } from '@/ui/WheelDatePicker';

const NO_ORDERS: OrderSummary[] = [];
const NO_SIGNIFICANT_EVENTS: SignificantDateEvent[] = [];
const NO_SIGNIFICANT_DAYS: ReadonlySet<DateOnly> = new Set<DateOnly>();
const UNAVAILABLE_LOADS = {};
const NEW_ORDER_ROUTE = '/order/new';
const ORDER_DETAIL_ROUTE = '/order/[id]';
const CLIENT_DETAIL_ROUTE = '/client/[id]';

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

function readErrorDescription(error: unknown): string {
  const code = error instanceof RepositoryError ? error.code : undefined;
  switch (code) {
    case 'validation':
      return 'Не удалось прочитать данные для этого месяца.';
    case 'not_found':
      return 'Не удалось найти нужные записи. Повторите загрузку.';
    case 'conflict':
      return 'Данные изменились. Загрузите их ещё раз.';
    case 'needs_acknowledgement':
      return 'Для действия требуется подтверждение в карточке заказа. Повторите чтение календаря.';
    case 'storage':
      return 'Локальная база не ответила. Повторите загрузку.';
    default:
      return 'Не удалось прочитать данные. Повторите загрузку.';
  }
}

export default function CalendarScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {isDatabaseSupported() ? (
        <CalendarContent />
      ) : (
        <View style={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Календарь
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Для просмотра заказов откройте приложение на устройстве с локальной базой."
          />
        </View>
      )}
    </SafeAreaView>
  );
}

function CalendarContent() {
  const {
    month,
    selectedDate,
    selectDate,
    changeMonth,
    setDate,
    viewMode,
    weekIndex,
    expandWeek,
    collapseToMonth,
    shiftWeek,
  } = useCalendarState();
  const today = useToday();
  const [wheelVisible, setWheelVisible] = useState(false);
  const [significantBusy, setSignificantBusy] = useState(false);
  const [significantError, setSignificantError] = useState<string | null>(null);
  const { rows, isLoading, isStale, isError, error, reload } = useCalendarOrders(month);
  const settings = useSettings();
  const significantDatesEnabled = useSetting('calendar_significant_dates_enabled');
  const api = useOrdersStore();
  const key = calendarQueryKey(month);
  const hasPage = useStore(api, (state) => state.pages[key] !== undefined);
  const sitemap = useSitemap();
  const canCreate = hasRoute(sitemap, NEW_ORDER_ROUTE);
  const canOpen = hasRoute(sitemap, ORDER_DETAIL_ROUTE);
  const canOpenClient = hasRoute(sitemap, CLIENT_DETAIL_ROUTE);

  useFocusEffect(
    useCallback(() => {
      if (!isStale || isLoading || isError) return;
      const meta = api.selectors.queryMeta(api.getState(), key);
      if (meta?.status === 'ready' && meta.stale) void api.loadCalendar(month);
    }, [api, key, month, isStale, isLoading, isError]),
  );

  // Устаревшее членство не рисуем как актуальное. Ноль появляется только после успешного чтения.
  const limit = settings.values.daily_order_limit;
  // Выключенный лимит — отдельный флаг: значение лимита сохраняется.
  const limitEnabled = settings.values.daily_order_limit_enabled;
  const ready =
    hasPage &&
    !isStale &&
    !isLoading &&
    !isError &&
    settings.loaded &&
    !settings.isLoading &&
    !settings.isError;
  const grouping = useMemo(
    () => (ready ? groupCalendarOrders(rows, month, limit, limitEnabled) : undefined),
    [ready, rows, month, limit, limitEnabled],
  );
  const selectedLoad = grouping?.dayLoads[selectedDate];
  const selectedOrders = grouping?.ordersByDate[selectedDate] ?? NO_ORDERS;
  const isUpdating = isStale || (hasPage && isLoading) || (settings.loaded && settings.isLoading);
  const title = `${formatDateWithWeekday(selectedDate)}${selectedDate === today ? ' · Сегодня' : ''}`;

  // Значимые даты читаются ТОЛЬКО при включённом флаге: при `false` хук не
  // обращается к базе и возвращает пустой набор.
  const significant = useCalendarSignificantDates(significantDatesEnabled);

  // Диапазон проекции повторяет видимую сетку: месяц — от первого дня первой
  // недели до последнего дня последней (соседние дни тоже подсвечиваются);
  // неделя — границы активной строки. Так маркер есть у всех видимых ячеек.
  const significantRange = useMemo(() => {
    if (viewMode === 'week') {
      const weeks = buildCalendarWeeks(month);
      const activeWeek =
        weeks[Math.min(Math.max(weekIndex, 0), weeks.length - 1)] ?? weeks[0] ?? [];
      return calendarWeekBounds(activeWeek);
    }
    const weeks = buildCalendarWeeks(month);
    const firstCell = weeks[0]?.[0];
    const lastWeek = weeks[weeks.length - 1];
    const lastCell = lastWeek?.[lastWeek.length - 1];
    if (firstCell === undefined || lastCell === undefined) return null;
    return { from: firstCell.date, to: lastCell.date };
  }, [month, viewMode, weekIndex]);

  const significantDays = useMemo<ReadonlySet<DateOnly>>(() => {
    if (!significantDatesEnabled || significantRange === null) return NO_SIGNIFICANT_DAYS;
    return projectSignificantDatesToRange(significant.entries, significantRange).daysWithEvents;
  }, [significantDatesEnabled, significantRange, significant.entries]);

  const significantEvents = useMemo<SignificantDateEvent[]>(() => {
    if (!significantDatesEnabled) return NO_SIGNIFICANT_EVENTS;
    return significantDateEventsForDay(significant.entries, selectedDate);
  }, [significantDatesEnabled, significant.entries, selectedDate]);

  // Запись флага — как у соседних булевых настроек: оптимистичной подмены нет,
  // значения берутся из общего снимка после успешной записи.
  const toggleSignificantDates = async (next: boolean) => {
    if (significantBusy) return;
    setSignificantBusy(true);
    setSignificantError(null);
    try {
      await api.setSetting('calendar_significant_dates_enabled', next);
    } catch {
      setSignificantError('Не удалось изменить переключатель. Попробуйте ещё раз.');
    } finally {
      setSignificantBusy(false);
    }
  };

  // Мастер и карточка подключаются своими подзадачами. Пока маршрутов нет, не ведём на 404.
  const createOrder = () => {
    if (canCreate)
      router.push({ pathname: NEW_ORDER_ROUTE, params: { dueDate: selectedDate } } as Href);
  };
  const openOrder = (id: string) => {
    if (canOpen) router.push({ pathname: ORDER_DETAIL_ROUTE, params: { id } } as Href);
  };
  const openClient = (id: string) => {
    if (canOpenClient) router.push({ pathname: CLIENT_DETAIL_ROUTE, params: { id } } as Href);
  };

  return (
    <View style={styles.screen}>
      <FlashList
        data={selectedOrders}
        keyExtractor={(order) => order.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={OrderSeparator}
        renderItem={({ item }) => (
          <CalendarOrderRow order={item} today={today} onPress={canOpen ? openOrder : undefined} />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              Календарь
            </Text>
            <CalendarMonth
              month={month}
              selectedDate={selectedDate}
              today={today}
              dayLoads={grouping?.dayLoads ?? UNAVAILABLE_LOADS}
              onSelectDate={selectDate}
              onMonthChange={changeMonth}
              onOpenDatePicker={() => setWheelVisible(true)}
              onTodayPress={() => setDate(wheelToday())}
              viewMode={viewMode}
              weekIndex={weekIndex}
              onExpandWeek={expandWeek}
              onCollapseWeek={collapseToMonth}
              onShiftWeek={shiftWeek}
              significantDateDays={significantDays}
              showSignificantDates={significantDatesEnabled}
            />
            <Card>
              <View style={styles.switchRow}>
                <View style={styles.switchTextBlock}>
                  <Text style={styles.switchLabel}>Значимые даты</Text>
                  <Text style={styles.switchHint}>
                    {significantDatesEnabled
                      ? 'Включено: в календаре видны дни со значимыми датами клиентов.'
                      : 'Выключено: календарь показывает только заказы.'}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Значимые даты клиентов в календаре"
                  accessibilityHint="Включает подсветку дней со значимыми датами и список дат выбранного дня"
                  accessibilityRole="switch"
                  accessibilityState={{ checked: significantDatesEnabled, busy: significantBusy }}
                  disabled={significantBusy}
                  value={significantDatesEnabled}
                  onValueChange={(next) => void toggleSignificantDates(next)}
                  trackColor={{ false: palette.borderStrong, true: palette.caramelSoft }}
                  thumbColor={significantDatesEnabled ? palette.caramel : palette.surface}
                />
              </View>
              {significantError !== null ? (
                <Text accessibilityRole="alert" style={styles.switchError}>
                  {significantError}
                </Text>
              ) : null}
            </Card>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {title}
            </Text>
            {isError || settings.isError ? (
              <Card muted>
                <View style={styles.state}>
                  <Text accessibilityRole="alert" style={styles.sectionTitle}>
                    {isError ? 'Не удалось загрузить заказы' : 'Не удалось загрузить лимит заказов'}
                  </Text>
                  <Text style={styles.text}>
                    {readErrorDescription(isError ? error : settings.error)}
                  </Text>
                  <Button
                    title="Повторить загрузку"
                    variant="secondary"
                    onPress={() => {
                      if (isError && api.getState().queries[key]?.status === 'error') void reload();
                      if (settings.isError && api.getState().queries.settings?.status === 'error') {
                        void settings.reload();
                      }
                    }}
                  />
                </View>
              </Card>
            ) : selectedLoad === undefined ? (
              <View style={styles.loading}>
                <ActivityIndicator color={palette.cocoa500} />
                <Text accessibilityLiveRegion="polite" style={styles.text}>
                  {isUpdating ? 'Обновляем календарь…' : 'Загружаем календарь…'}
                </Text>
              </View>
            ) : (
              <>
                <Card muted>
                  <View style={styles.state}>
                    {selectedLoad.category !== null && selectedLoad.freePlaces !== null ? (
                      <>
                        <Text accessibilityLiveRegion="polite" style={styles.sectionTitle}>
                          {CALENDAR_LOAD_LABELS[selectedLoad.category]}
                        </Text>
                        <Text style={styles.text}>
                          Заказов: {selectedLoad.count} · Свободных мест: {selectedLoad.freePlaces}
                        </Text>
                        <Text style={styles.text}>
                          Дневной лимит: {limit}. Новые заказы можно добавлять при любой загрузке.
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text accessibilityLiveRegion="polite" style={styles.sectionTitle}>
                          Заказов: {selectedLoad.count}
                        </Text>
                        <Text style={styles.text}>
                          Дневной лимит выключен. Число заказов показано без категорий и свободных
                          мест.
                        </Text>
                      </>
                    )}
                  </View>
                </Card>
                {selectedLoad.count === 0 ? (
                  <EmptyState
                    title="На этот день заказов нет"
                    description={
                      canCreate
                        ? 'Можно создать заказ на выбранную дату — он появится здесь.'
                        : 'Можно выбрать другой день, чтобы посмотреть его заказы.'
                    }
                    actionTitle={canCreate ? 'Новый заказ' : undefined}
                    onAction={canCreate ? createOrder : undefined}
                  />
                ) : null}
                <View style={styles.state}>
                  <Button
                    title="Новый заказ"
                    onPress={createOrder}
                    disabled={!canCreate}
                    fullWidth
                  />
                  {!canCreate ? (
                    <Text style={styles.text}>Создание заказов пока недоступно.</Text>
                  ) : null}
                </View>
                {significantDatesEnabled ? (
                  <CalendarSignificantDates events={significantEvents} onOpenClient={openClient} />
                ) : null}
              </>
            )}
          </View>
        }
      />
      {/*
        Пикер вынесен из FlashList сознательно. Раньше он рендерился через
        ListFooterComponent, то есть ВНУТРИ вертикального FlashList, а его
        колёса — тоже виртуализированные списки. Такая вложенность ломала
        оконную виртуализацию и печатала предупреждение VirtualizedList.
        Как сосед списка пикер живёт отдельным модальным шитом и на прокрутку
        календаря не влияет.
      */}
      <WheelDatePicker
        visible={wheelVisible}
        value={selectedDate}
        onConfirm={(date) => {
          setDate(date);
          setWheelVisible(false);
        }}
        onCancel={() => setWheelVisible(false)}
      />
    </View>
  );
}

function OrderSeparator() {
  return <View style={styles.separator} />;
}

function CalendarOrderRow({
  order,
  today,
  onPress,
}: {
  order: OrderSummary;
  today: DateOnly;
  onPress?: (id: string) => void;
}) {
  const balance = useOrderBalance(order.id);
  if (balance === undefined) return null;
  return (
    <TodayOrderRow
      order={order}
      balance={balance}
      today={today}
      context="calendar"
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  header: { gap: spacing.md, paddingBottom: spacing.md },
  title: { color: palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
  sectionTitle: { color: palette.cocoa900, fontSize: fontSize.subtitle, fontWeight: '600' },
  text: { color: palette.cocoa700, fontSize: fontSize.body },
  state: { gap: spacing.sm },
  loading: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  separator: { height: spacing.sm },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: hitSlopSize,
  },
  switchTextBlock: { flexShrink: 1 },
  switchLabel: { fontSize: fontSize.body, fontWeight: '600', color: palette.cocoa900 },
  switchHint: { marginTop: spacing.xs, fontSize: fontSize.small, color: palette.textMuted },
  switchError: { marginTop: spacing.sm, fontSize: fontSize.small, color: palette.danger },
});
