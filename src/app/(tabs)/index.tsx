import { router, useSitemap, type Href } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { RepositoryError } from '@/data/repositories/types';
import { formatDateWithWeekday } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { useOrdersStore } from '@/features/orders/CompositionProvider';
import { OrderListCard } from '@/features/orders/components/OrderListCard';
import { useToday, useTodayOrders } from '@/features/orders/hooks';
import { todayQueryKey } from '@/features/orders/keys';
import { groupTodayOrders } from '@/features/orders/today';

/**
 * Экран «Сегодня» — точка входа в приложение.
 *
 * §5 `plans/STAGE-2-ORDERS.md`: три секции «Просрочено» / «На сегодня» /
 * «На завтра» по активным заказам со сроком до завтра включительно. Данные
 * приходят из общего кэша заказов ([`useTodayOrders`](../../src/features/orders/hooks.ts:105)),
 * группировка и сумма — из чистого модуля [`groupTodayOrders`](../../src/features/orders/today.ts:60).
 *
 * Деньги нигде не считаются на экране: строки показывают готовый доменный
 * баланс, а сумма «К оплате по этим заказам» — сводку `summarizeBalances`
 * по трём видимым секциям.
 *
 * Диагностическая карточка базы убрана: §5 требует, чтобы на месте сводки
 * были данные заказов, а диагностика оставалась инструментом разработчика,
 * а не частью продуктового экрана.
 */

/** Маршрут карточки заказа. Строки «Сегодня» ведут в него, как и остальные экраны. */
const ORDER_DETAIL_ROUTE = '/order/[id]';
const NEW_ORDER_ROUTE = '/order/new';
/** ЛК кондитера — вне таб-бара; вход только отсюда. */
const PROFILE_ROUTE = '/profile';
/** Каталог изделий — раздел справочника; открывается из шапки «Сегодня». */
const CATALOG_ROUTE = '/catalog';
/**
 * Справочник ингредиентов (правка №13 EDIT-18, визуальный гейт): вход перенесён
 * из шапки каталога на «Сегодня» — ингредиенты правят рядом с ежедневными
 * действиями, а не внутри каталога изделий.
 */
const INGREDIENTS_ROUTE = '/ingredients';

/** Узел карты экранов Expo Router. */
type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/**
 * Проверяет наличие маршрута в карте экранов, чтобы не вести на 404.
 *
 * Карточку реализует эта подзадача; проверка нужна, чтобы до её готовности
 * или при явном отсутствии маршрута строка не вела в никуда.
 */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** Заголовок и сообщение для состояния ошибки чтения. */
interface ErrorMessage {
  title: string;
  description: string;
}

/**
 * Превращает ошибку чтения в понятный текст, различая её по коду
 * [`RepositoryError`](../../src/data/repositories/types.ts:83). Для чтения
 * списка практичен `storage`, но остальные коды обрабатываются явно, чтобы
 * новая причина не превратилась в безликое «что-то пошло не так».
 */
function readErrorMessage(error: unknown): ErrorMessage {
  if (error instanceof RepositoryError) {
    switch (error.code) {
      case 'storage':
        return {
          title: 'Не удалось прочитать заказы',
          description: 'Локальная база не ответила. Проверьте устройство и повторите чтение.',
        };
      case 'not_found':
        return {
          title: 'Заказы не найдены',
          description: 'Записи исчезли. Повторите чтение.',
        };
      case 'conflict':
        return {
          title: 'Данные изменились',
          description: 'Заказы были изменены в другом месте. Обновите список.',
        };
      case 'needs_acknowledgement':
        return {
          title: 'Требуется подтверждение',
          description: 'Это действие подтверждается в карточке заказа.',
        };
      case 'validation':
        return {
          title: 'Некорректный запрос',
          description: 'Параметры чтения отклонены. Сообщите разработчику.',
        };
      default:
        return {
          title: 'Не удалось загрузить заказы',
          description: 'Повторите чтение.',
        };
    }
  }

  return {
    title: 'Не удалось загрузить заказы',
    description: 'Повторите чтение.',
  };
}

/**
 * На web без доступного SQLite провайдер заказов не монтируется (см.
 * `app/_layout.tsx`). Показываем честное «данные недоступны», а не пустую базу.
 */
export default function TodayScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    // ПЕРЕСМОТР (правка №19, EDIT-24, визуальный гейт). Это ТАБ-экран: нижний
    // inset уже учтён таб-баром, поэтому `'bottom'` в `edges` не добавляется.
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>Сегодня</Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка. Web — режим предпросмотра вёрстки."
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <TodayContent />;
}

/** Данные и состояния секций «Сегодня»; монтируется только при доступной базе. */
function TodayContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const day = useToday();
  const { rows, isLoading, isError, error, isStale, reload } = useTodayOrders();
  const sitemap = useSitemap();
  const canOpen = hasRoute(sitemap, ORDER_DETAIL_ROUTE);
  const canCreate = hasRoute(sitemap, NEW_ORDER_ROUTE);
  const canOpenIngredients = hasRoute(sitemap, INGREDIENTS_ROUTE);

  /** Строки всех экранов ведут в один маршрут карточки, а не в копии (§5). */
  const openOrder = (id: string) => {
    if (canOpen) router.push({ pathname: ORDER_DETAIL_ROUTE, params: { id } } as Href);
  };

  // Статус ключа запроса и наличие хотя бы одного прочитанного результата
  // отличают «ещё не читали» от «прочитали и пусто»: без этого первый кадр
  // показал бы ложный ноль до начала чтения (§4). Оба селектора возвращают
  // примитивы, поэтому подписка не вызывает лишних рендеров.
  const api = useOrdersStore();
  const key = todayQueryKey(day);
  const hasData = useStore(api, (state) => state.pages[key] !== undefined);
  const status = useStore(api, (state) => state.queries[key]?.status);
  const settled = status !== undefined && status !== 'loading';

  // После мутации выборка помечается устаревшей. Перечитываем сразу, но
  // продолжаем показывать прежние строки с индикатором, а не ложный ноль (§4).
  useEffect(() => {
    if (isStale) void reload();
  }, [isStale, reload]);

  const groups = useMemo(() => groupTodayOrders(rows, day), [rows, day]);

  const showInitialLoading = !settled && !hasData;
  const isUpdating = hasData && (isStale || isLoading);
  const isEmpty =
    settled &&
    !isError &&
    groups.overdue.length === 0 &&
    groups.today.length === 0 &&
    groups.tomorrow.length === 0;

  const message = readErrorMessage(error);

  const sections = [
    {
      key: 'overdue',
      title: 'Просрочено',
      rows: groups.overdue,
      emptyText: 'Нет заказов с просроченным долгом.',
    },
    {
      key: 'today',
      title: 'На сегодня',
      rows: groups.today,
      emptyText: 'На сегодня заказов нет.',
    },
    {
      key: 'tomorrow',
      title: 'На завтра',
      rows: groups.tomorrow,
      emptyText: 'На завтра заказов нет.',
    },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/*
        ПЕРЕСМОТР (правка №10, EDIT-15 §3.1): шапка вынесена из `ScrollView`
        и не уезжает при прокрутке. Заголовок с датой и входами короткий и
        статичный, поэтому честнее зафиксировать его отдельным блоком над
        прокручиваемым контентом, чем считать индексы `stickyHeaderIndices`.
      */}
      <View style={styles.header}>
        {/*
          ПЕРЕСМОТР (правка №13, EDIT-18, визуальный гейт). Заголовок «Сегодня»
          и дата — в одной строке; действия — компактной строкой ниже.
          Каталог — не таб: изделия правят редко, вход нужен рядом с ежедневными
          действиями. Сюда же добавлен вход в справочник ингредиентов (перенесён
          из шапки каталога). Действия — текстовые ссылки, а не полноразмерные
          `Button`: три кнопки занимали строку в 44 pt. Зона нажатия ≥ 44 pt
          обеспечена `hitSlop`, высота строки — по тексту.
        */}
        <View style={styles.headerRow}>
          <Text style={styles.title}>Сегодня</Text>
          <Text style={styles.date}>{formatDateWithWeekday(day)}</Text>
        </View>
        <View style={styles.headerActions}>
          <HeaderAction label="Каталог" onPress={() => router.push(CATALOG_ROUTE as Href)} />
          {canOpenIngredients ? (
            <HeaderAction
              label="Ингредиенты"
              onPress={() => router.push(INGREDIENTS_ROUTE as Href)}
            />
          ) : null}
          <HeaderAction label="Профиль" onPress={() => router.push(PROFILE_ROUTE as Href)} />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {isUpdating ? <Text style={styles.updating}>Обновляем данные…</Text> : null}

        {showInitialLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Загружаем заказы…</Text>
          </View>
        ) : isError ? (
          <Card muted style={styles.errorCard}>
            <Text style={styles.errorTitle}>{message.title}</Text>
            <Text style={styles.errorText}>{message.description}</Text>
            <Button
              title="Повторить загрузку"
              variant="secondary"
              onPress={() => {
                void reload();
              }}
              style={styles.errorButton}
            />
          </Card>
        ) : isEmpty ? (
          <EmptyState
            title="На ближайшие дни заказов нет"
            description={
              canCreate
                ? 'Просроченных долгов нет, на сегодня и завтра заказов тоже. Создайте заказ — он появится здесь вместе со сроком выдачи.'
                : 'Просроченных долгов нет, на сегодня и завтра заказов тоже. Заказы появятся здесь, когда добавятся.'
            }
            actionTitle={canCreate ? 'Новый заказ' : undefined}
            onAction={canCreate ? () => router.push(NEW_ORDER_ROUTE as Href) : undefined}
          />
        ) : (
          <>
            <Card muted style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>К оплате по этим заказам</Text>
              <MoneyText
                value={groups.dueTotal}
                size="display"
                tone={groups.dueTotal > 0 ? 'danger' : 'default'}
              />
            </Card>

            {sections.map((section) => (
              <View key={section.key} style={styles.section}>
                <Text style={styles.sectionTitle}>{section.title}</Text>
                {section.rows.length === 0 ? (
                  <Card muted>
                    <Text style={styles.sectionEmpty}>{section.emptyText}</Text>
                  </Card>
                ) : (
                  <View style={styles.list}>
                    {section.rows.map(({ order, balance }) => (
                      <OrderListCard
                        key={order.id}
                        order={order}
                        balance={balance}
                        context="today"
                        today={day}
                        onPress={canOpen ? openOrder : undefined}
                      />
                    ))}
                  </View>
                )}
              </View>
            ))}

            {/*
              ПЕРЕСМОТР (правка №10, EDIT-15 §3.3): главное действие «Новый
              заказ» стоит внизу, после списка, — под большим пальцем, и не
              оттесняет данные дня. При пустом дне его показывает пустое
              состояние, поэтому одновременно они не показываются.
            */}
            {canCreate ? (
              <Button
                title="Новый заказ"
                fullWidth
                style={styles.cta}
                onPress={() => router.push(NEW_ORDER_ROUTE as Href)}
              />
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Компактное действие шапки «Сегодня» (правка №13, EDIT-18, визуальный гейт).
 *
 * Обычная [`Button`](Button.tsx:1) держит `minHeight` в 44 pt — три такие
 * кнопки не помещаются в одну строку с заголовком. Здесь — текстовая ссылка
 * высотой по шрифту, а достаточную зону нажатия даёт `hitSlop`.
 */
function HeaderAction({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={hitSlopSize / 2}
      onPress={onPress}
      style={({ pressed }) => [styles.headerAction, pressed && styles.headerActionPressed]}
    >
      <Text style={styles.headerActionLabel}>{label}</Text>
    </Pressable>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.palette.background,
    },
    /**
     * ПЕРЕСМОТР (правка №10, EDIT-15 §3.1): фиксированная шапка над прокруткой.
     * Фон и нижняя граница отделяют её от списка, чтобы под ней не просвечивал
     * уезжающий контент.
     */
    header: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      backgroundColor: theme.palette.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.palette.border,
    },
    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xxl,
    },
    /**
     * ПЕРЕСМОТР (правка №13, EDIT-18, визуальный гейт). Верхняя строка —
     * заголовок и дата на одной линии (по базовой), ниже — строка компактных
     * действий. Полноразмерные `Button` (44 pt) в одну строку с заголовком
     * не помещались.
     */
    headerRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      marginTop: spacing.xs,
    },
    /** Компактное действие шапки: высота по шрифту, без «подушки» кнопки. */
    headerAction: { justifyContent: 'center' },
    headerActionPressed: { opacity: 0.7 },
    headerActionLabel: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa500,
    },
    title: {
      fontSize: fontSize.display,
      fontWeight: '700',
      color: theme.palette.cocoa900,
    },
    date: {
      fontSize: fontSize.body,
      color: theme.palette.textMuted,
    },
    updating: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
    },
    centered: {
      alignItems: 'center',
      paddingVertical: spacing.xxl,
      gap: spacing.md,
    },
    stateText: {
      fontSize: fontSize.body,
      color: theme.palette.textMuted,
    },
    summaryCard: {
      marginTop: spacing.lg,
    },
    summaryLabel: {
      fontSize: fontSize.small,
      color: theme.palette.cocoa700,
      fontWeight: '600',
      marginBottom: spacing.sm,
    },
    section: {
      marginTop: spacing.xl,
    },
    sectionTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.cocoa900,
      marginBottom: spacing.md,
    },
    sectionEmpty: {
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.textMuted,
    },
    list: {
      gap: spacing.sm,
    },
    errorCard: {
      marginTop: spacing.lg,
    },
    errorTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.danger,
    },
    errorText: {
      marginTop: spacing.sm,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
    errorButton: {
      marginTop: spacing.lg,
    },
    /** CTA «Новый заказ» после списка (EDIT-15 §3.3). */
    cta: {
      marginTop: spacing.xl,
    },
  });
