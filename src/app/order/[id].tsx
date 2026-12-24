import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { RepositoryError } from '@/data/repositories/types';
import type { AcknowledgedBalance } from '@/data/repositories/shared';
import type { OrderStatus } from '@/domain/orderStatus';
import type { TaxSettings } from '@/domain/tax';
import { OrderCard } from '@/features/orders/components/OrderCard';
import { currentIsoDateTime, PaymentSheet } from '@/features/orders/components/PaymentSheet';
import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';
import {
  useAddPayment,
  useChangeOrderStatus,
  useOrder,
  useOrderBalance,
  useSettings,
  useToday,
  useUpdateOrder,
} from '@/features/orders/hooks';
import {
  orderCardActions,
  orderMutationErrorMessage,
  orderReminderView,
  readAcknowledgement,
} from '@/features/orders/orderCard';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Карточка заказа — пункт 5 плана и §5 `plans/STAGE-2-ORDERS.md`.
 *
 * Маршрут `/order/:id` поверх вкладок, в том числе по прямой ссылке; параметр
 * читается через [`useLocalSearchParams()`](https://docs.expo.dev/router/reference/url-parameters/).
 * Отсутствующий или неверный ID — «Заказ не найден» и выход к списку, не падение.
 *
 * Данные: полная карточка (`useOrder`) и **единый доменный баланс** по ID
 * (`useOrderBalance`) — второй формулы остатка нет. Состав, платежи и деньги
 * рисует презентационный [`OrderCard`](../../src/features/orders/components/OrderCard.tsx:1);
 * подтверждения и запись принадлежат экрану.
 *
 * Смена статуса идемпотентна по `expectedStatus` (конкретная попытка перехода).
 * Если репозиторий ответил `needs_acknowledgement`, показываем предупреждение
 * и повторно подтверждаем с **актуальными суммами той же попытки** (§2.2).
 */

/** Ключ карточки в кэше: тот же, что у хука `useOrder`. */
function orderKey(id: string): string {
  return `order|${id}`;
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function OrderScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Заказ
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <OrderContent />;
}

function OrderContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? undefined : params.id;

  const api = useOrdersStore();
  const today = useToday();
  const { detail, isLoading, isStale, isError, error, reload } = useOrder(id);
  const balance = useOrderBalance(id);
  const changeStatus = useChangeOrderStatus();
  const addPayment = useAddPayment();
  const updateOrder = useUpdateOrder();
  // Настройки налога для предварительной чистой прибыли по заказу (мини-правка
  // 5-3, пункт 4). Тип клиента берётся из снимка заказа внутри карточки.
  const settings = useSettings();
  const taxSettings = useMemo<TaxSettings>(
    () => ({
      mode: settings.values.tax_mode,
      rates: {
        individualPercent: settings.values.tax_rate_individual,
        legalPercent: settings.values.tax_rate_legal,
      },
    }),
    [settings.values.tax_mode, settings.values.tax_rate_individual, settings.values.tax_rate_legal],
  );

  const service = useOrdersService();
  const [actionError, setActionError] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);

  // Статус ключа отличает «ещё не читали» от «прочитали и нет заказа»:
  // без этого первый кадр до начала чтения показал бы ложное «не найден».
  const status = useStore(api, (state) =>
    id === undefined ? undefined : state.queries[orderKey(id)]?.status,
  );
  const settled = status !== undefined && status !== 'loading';

  // После мутации выборка помечается устаревшей — перечитываем карточку (§4).
  useEffect(() => {
    if (isStale) void reload();
  }, [isStale, reload]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/orders');
  };

  /**
   * Синхронизирует напоминания заказа после мутации (§8.3). Сбой уведомлений
   * не должен влиять на уже выполненное действие: сервис проглатывает отказы
   * ОС, а запись `notification_ids` идёт вне транзакции заказа.
   */
  const syncReminders = async () => {
    if (id === undefined) return;
    try {
      await service.reminders.syncOrder(id);
    } catch {
      // Досоздаст сверка при следующем старте приложения.
    }
  };

  /** Отправляет переход; при предупреждении — подтверждает повторно. */
  const runStatus = async (to: OrderStatus, acknowledged?: AcknowledgedBalance) => {
    if (detail === undefined) return;
    setActionError(null);

    try {
      await changeStatus.submit(id as string, {
        to,
        expectedStatus: detail.status,
        ...(acknowledged === undefined ? {} : { acknowledgedBalance: acknowledged }),
      });
      // Смена статуса пересобирает напоминания: выдача/отмена снимают их,
      // возврат в работу — планирует заново.
      await syncReminders();
    } catch (caught) {
      const ack = readAcknowledgement(caught);
      if (ack !== null) {
        Alert.alert('Подтвердите действие', ack.warning, [
          { text: 'Отмена', style: 'cancel' },
          { text: 'Подтвердить', onPress: () => void runStatus(ack.to, ack.balance) },
        ]);
        return;
      }

      setActionError(orderMutationErrorMessage(caught));
      // При конфликте состояние изменилось в другом месте — перечитываем карточку.
      if (caught instanceof RepositoryError && caught.code === 'conflict') void reload();
    }
  };

  /** Запрос статусного действия: отмена всегда требует подтверждения. */
  const requestStatus = (to: OrderStatus) => {
    if (to === 'cancelled') {
      Alert.alert(
        'Отменить заказ?',
        'История платежей сохранится. Если по заказу были получены деньги, приложение предупредит о возврате.',
        [
          { text: 'Не отменять', style: 'cancel' },
          {
            text: 'Отменить заказ',
            style: 'destructive',
            onPress: () => void runStatus('cancelled'),
          },
        ],
      );
      return;
    }
    void runStatus(to);
  };

  const runPayment = async (input: {
    amount: number;
    method: 'cash' | 'card' | 'sbp' | 'other';
    note: string | null;
  }) => {
    setPaymentError(null);
    try {
      await addPayment.submit(id as string, {
        amount: input.amount,
        // Сохраняется фактический момент получения денег, а не «обещали заплатить».
        paidAt: currentIsoDateTime(),
        method: input.method,
        note: input.note,
      });
      setPaymentOpen(false);
      // Доплата могла сдвинуть плановые дни — пересобираем напоминания.
      await syncReminders();
    } catch (caught) {
      setPaymentError(orderMutationErrorMessage(caught));
      if (caught instanceof RepositoryError && caught.code === 'conflict') void reload();
    }
  };

  /**
   * Пишет per-order настройку напоминаний через `orders.update` (правка №6)
   * и пересобирает уведомления системным `syncOrder`. Сбой ОС запись не
   * откатывает: `notification_ids` пишутся вне транзакции заказа.
   *
   * ПЕРЕСМОТР (правка №9, EDIT-9 РЕВИЗИЯ 2, §5). Разрешение ОС запрашивается
   * **в контексте первого включения** напоминания в карточке (как в клиентском
   * образце `enableReminder`): при включении флага сначала идёт
   * `requestPermission()`, затем запись флага `order_reminders_prompted` и
   * `orders.update`. Отказ ненавязчив — включение не откатывается (флаг остаётся
   * `true`): уведомления не придут, пока разрешение не выдадут в настройках
   * системы. Выключение запрос не делает.
   */
  const runReminderUpdate = async (input: {
    reminderEnabled?: boolean;
    reminderDaysBefore?: number;
    reminderTime?: string | null;
  }) => {
    if (id === undefined) return;
    setReminderError(null);
    try {
      if (input.reminderEnabled === true) {
        await service.reminders.requestPermission();
        await api.setSetting('order_reminders_prompted', true);
      }
      await updateOrder.submit(id, input);
      await syncReminders();
    } catch (caught) {
      setReminderError(orderMutationErrorMessage(caught));
      if (caught instanceof RepositoryError && caught.code === 'conflict') void reload();
    }
  };

  const showInitialLoading = !settled && detail === undefined;
  const notFound = settled && !isError && detail === undefined;
  const isUpdating = detail !== undefined && (isStale || isLoading);

  const actions =
    detail === undefined ? null : orderCardActions(detail.status, balance !== undefined);
  const busy = changeStatus.busy || addPayment.busy || updateOrder.busy;

  // Модель блока «Напоминания» (§9.1): считает чистая функция по домену, а не
  // экран. Источник `enabled` — per-order флаг заказа (правка №6), а не
  // глобальная настройка профиля. Состояние разрешения ОС в модели не живёт
  // (правка №9, EDIT-9 РЕВИЗИЯ 2 §5): запрос разрешения — побочный эффект
  // включения напоминания, а не отдельная UI-сущность.
  const reminder =
    detail === undefined
      ? undefined
      : orderReminderView(
          {
            id: detail.id,
            status: detail.status,
            dueDate: detail.dueDate,
            dueTime: detail.dueTime,
            reminderTime: detail.reminderTime,
            reminderEnabled: detail.reminderEnabled,
            reminderDaysBefore: detail.reminderDaysBefore,
            clientName: detail.client?.name ?? '',
          },
          {
            today,
            enabled: detail.reminderEnabled,
          },
        );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {/*
          §3.3 (EDIT-18, визуальный гейт): «Назад» и карандаш «Редактировать» —
          в одной строке (Назад слева, карандаш справа). Заголовок «Заказ» убран:
          карточка узнаётся по содержимому, название экрана не дублируется.
        */}
        <View style={styles.titleRow}>
          <BackButton onPress={goBack} />
          {actions !== null && actions.canEdit ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Редактировать заказ"
              accessibilityHint="Повод, заметка и срок заказа"
              hitSlop={hitSlopSize / 4}
              onPress={() => {
                const orderId = detail?.id;
                if (orderId === undefined) return;
                router.push({ pathname: '/order/[id]/edit', params: { id: orderId } });
              }}
              style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}
            >
              <Ionicons
                name="create-outline"
                size={fontSize.title}
                color={theme.palette.cocoa700}
              />
            </Pressable>
          ) : null}
        </View>

        {isUpdating ? (
          <Text accessibilityLiveRegion="polite" style={styles.updating}>
            Обновляем карточку…
          </Text>
        ) : null}

        {showInitialLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Загружаем заказ…</Text>
          </View>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить заказ"
            description={orderMutationErrorMessage(error)}
            actionTitle="Повторить"
            onAction={() => void reload()}
          />
        ) : notFound ? (
          <EmptyState
            title="Заказ не найден"
            description="Возможно, ссылка устарела или заказ был удалён."
            actionTitle="К списку заказов"
            onAction={goBack}
          />
        ) : detail !== undefined && balance !== undefined && actions !== null ? (
          <>
            {actionError !== null ? (
              <View style={styles.errorCard}>
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {actionError}
                </Text>
              </View>
            ) : null}

            {linkError !== null ? (
              <View style={styles.errorCard}>
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {linkError}
                </Text>
              </View>
            ) : null}

            <OrderCard
              order={detail}
              balance={balance}
              actions={actions}
              today={today}
              taxSettings={taxSettings}
              taxInNetProfit={settings.values.tax_in_net_profit}
              reminder={reminder}
              onReminderEnabledChange={(value) =>
                void runReminderUpdate({ reminderEnabled: value })
              }
              onReminderDaysChange={(value) =>
                void runReminderUpdate({ reminderDaysBefore: value })
              }
              onReminderTimeChange={(value) => void runReminderUpdate({ reminderTime: value })}
              reminderError={reminderError}
              onStatusPress={requestStatus}
              onAddPayment={() => {
                setPaymentError(null);
                setPaymentOpen(true);
              }}
              onEdit={
                actions.canEdit
                  ? () => router.push({ pathname: '/order/[id]/edit', params: { id: detail.id } })
                  : undefined
              }
              onOpenClient={(clientId) =>
                router.push({ pathname: '/client/[id]', params: { id: clientId } })
              }
              onLinkError={setLinkError}
              busy={busy}
            />
          </>
        ) : null}
      </ScrollView>

      {detail !== undefined && balance !== undefined ? (
        <PaymentSheet
          visible={paymentOpen}
          due={balance.due}
          balanceOrder={detail}
          today={today}
          busy={addPayment.busy}
          error={paymentError}
          onClose={() => {
            if (addPayment.busy) return;
            setPaymentOpen(false);
          }}
          onSubmit={(input) => void runPayment(input)}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** Кнопка «Назад» в шапке карточки. */
function BackButton({ onPress }: { onPress: () => void }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Text
      accessibilityRole="button"
      accessibilityLabel="Назад"
      onPress={onPress}
      style={styles.back}
    >
      Назад
    </Text>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    editButton: {
      minHeight: hitSlopSize,
      minWidth: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
    },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    pressed: { opacity: 0.7 },
    updating: { fontSize: fontSize.small, color: theme.palette.textMuted },
    centered: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted },
    errorCard: {
      backgroundColor: theme.palette.dangerSoft,
      borderRadius: 12,
      padding: spacing.md,
    },
    errorText: { fontSize: fontSize.body, color: theme.palette.danger },
  });
