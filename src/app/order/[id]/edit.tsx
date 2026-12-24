import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Alert, Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { OrderDetail } from '@/data/repositories/shared';
import { RepositoryError } from '@/data/repositories/types';
import { orderEditPolicy } from '@/domain/orderStatus';
import {
  useAutoCollectReasonPreset,
  useClientAddresses,
  useReasonSuggestions,
} from '@/features/clients/hooks';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';
import { useOrder, useSettings, useToday, useUpdateOrder } from '@/features/orders/hooks';
import { editOverpaymentWarning, orderMutationErrorMessage } from '@/features/orders/orderCard';
import {
  evaluateOrderDraft,
  orderDraftFromDetail,
  orderWizardError,
  updateInputFromEvaluation,
  type OrderDraft,
  type WizardField,
} from '@/features/orders/orderWizard';
import {
  WizardDetailsStep,
  WizardItemsStep,
} from '@/features/orders/components/wizard/WizardSteps';
import {
  DraftField,
  WizardError,
  WizardHint,
  WizardSection,
} from '@/features/orders/components/wizard/WizardFields';

/**
 * Экран редактирования заказа (правка №1, §6.1).
 *
 * Тонкий маршрут поверх карточки: читает `id`, строит черновик из карточки
 * ([`orderDraftFromDetail()`](../../../features/orders/orderWizard.ts:1)) и
 * переиспользует шаги мастера без шага клиента — смена клиента запрещена в v1.
 * Для выданного заказа политика [`orderEditPolicy`](../../../domain/orderStatus.ts:1)
 * открывает только повод и заметку, поэтому остальные шаги не рендерятся.
 */

/** Ключ карточки в кэше: тот же, что у хука `useOrder`. */
function orderKey(id: string): string {
  return `order|${id}`;
}

/** Выход к карточке; у прямого запуска предыдущего экрана нет. */
function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/orders');
}

export default function EditOrderRoute() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <EditOrderContent />;
}

function EditOrderContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? undefined : params.id;

  const api = useOrdersStore();
  const service = useOrdersService();
  const today = useToday();
  const { detail, isLoading, isStale, isError, error, reload } = useOrder(id);
  const { submit, busy } = useUpdateOrder();
  const settings = useSettings();
  const reasonSuggestions = useReasonSuggestions();
  // ПЕРЕСМОТР (правка №6 EDIT-11, §5, вариант C): автосбор повода подчинён
  // настройке показа внутри хука — при выключенных подсказках запись не идёт.
  const saveReasonPreset = useAutoCollectReasonPreset();

  const status = useStore(api, (state) =>
    id === undefined ? undefined : state.queries[orderKey(id)]?.status,
  );
  const settled = status !== undefined && status !== 'loading';

  useEffect(() => {
    if (isStale) void reload();
  }, [isStale, reload]);

  const threshold = useMemo(
    () => ({
      mode: settings.values.prepayment_threshold_mode,
      percent: settings.values.prepayment_threshold,
      amount: settings.values.prepayment_threshold_amount,
    }),
    [
      settings.values.prepayment_threshold_mode,
      settings.values.prepayment_threshold,
      settings.values.prepayment_threshold_amount,
    ],
  );

  if (detail === undefined) {
    return (
      <Screen title="Редактирование заказа">
        {settled && isError ? (
          <EmptyState
            title="Не удалось загрузить заказ"
            description={orderMutationErrorMessage(error)}
            actionTitle="Повторить"
            onAction={() => void reload()}
          />
        ) : settled ? (
          <EmptyState
            title="Заказ не найден"
            description="Возможно, ссылка устарела или заказ был удалён."
            actionTitle="К списку заказов"
            onAction={goBack}
          />
        ) : (
          <Text style={styles.stateText}>{isLoading ? 'Загружаем заказ…' : 'Загружаем…'}</Text>
        )}
      </Screen>
    );
  }

  const policy = orderEditPolicy(detail.status);
  if (!policy.editable) {
    return (
      <Screen title="Редактирование заказа">
        <EmptyState
          title="Редактирование закрыто"
          description={policy.reason ?? 'Заказ нельзя редактировать.'}
          actionTitle="К карточке заказа"
          onAction={goBack}
        />
      </Screen>
    );
  }

  const save = async (draft: OrderDraft): Promise<void> => {
    const evaluation = evaluateOrderDraft(draft, today, threshold);
    if (!evaluation.input) return;

    const run = async () => {
      try {
        const updated = await submit(detail.id, updateInputFromEvaluation(evaluation.input!));
        if (!updated) return;
        // ПЕРЕСМОТР (правка №6 EDIT-11, §5, вариант C): автосбор остаётся, но
        // подчиняется настройке показа (гейт внутри `saveReasonPreset`).
        if (updated.reason !== null && updated.reason.trim() !== '') {
          try {
            await saveReasonPreset(updated.reason);
          } catch {
            // Подсказка не сохранилась — заказ всё равно уже записан.
          }
        }
        // Напоминания пересобираются после сохранения (§6.5): срок и статус
        // входят во вход домена напоминаний. Сбой ОС не откатывает запись.
        try {
          await service.reminders.syncOrder(detail.id);
        } catch {
          // Досоздаст сверка при следующем старте приложения.
        }
        goBack();
      } catch (caught) {
        if (caught instanceof RepositoryError && caught.code === 'conflict') void reload();
        Alert.alert('Не удалось сохранить', orderWizardError(caught, 'заказ'));
      }
    };

    const overpay =
      evaluation.totalAmount === null
        ? null
        : editOverpaymentWarning(
            {
              totalAmount: evaluation.totalAmount,
              dueDate: evaluation.input?.dueDate ?? detail.dueDate,
            },
            detail.payments,
            today,
          );
    if (overpay !== null) {
      Alert.alert('Переплата', overpay, [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Сохранить', onPress: () => void run() },
      ]);
      return;
    }
    await run();
  };

  return (
    <EditOrderForm
      detail={detail}
      today={today}
      settingsLoaded={settings.loaded}
      prepaymentThreshold={threshold}
      reasonSuggestions={reasonSuggestions}
      busy={busy}
      onSubmit={save}
    />
  );
}

function EditOrderForm({
  detail,
  today,
  settingsLoaded,
  prepaymentThreshold,
  reasonSuggestions,
  busy,
  onSubmit,
}: {
  detail: OrderDetail;
  today: string;
  settingsLoaded: boolean;
  prepaymentThreshold: { mode: 'percent' | 'amount'; percent: number; amount: number };
  reasonSuggestions: ReturnType<typeof useReasonSuggestions>;
  busy: boolean;
  onSubmit: (draft: OrderDraft) => Promise<void>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [initialDraft] = useState(() => orderDraftFromDetail(detail));
  const form = useForm<OrderDraft>({ defaultValues: initialDraft, shouldUnregister: false });
  const draft = useWatch({ control: form.control }) as OrderDraft;
  const [attempted, setAttempted] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const submitInFlight = useRef(false);

  const policy = orderEditPolicy(detail.status);
  const can = (field: 'due' | 'reason' | 'note' | 'delivery' | 'items' | 'discount') =>
    policy.fields.includes(field);

  const amounts = evaluateOrderDraft(draft, today, prepaymentThreshold);
  const { addresses, isLoading: addressesLoading } = useClientAddresses(initialDraft.client?.id);

  const fieldError = (field: WizardField) =>
    attempted ? amounts.issues.find((issue) => issue.field === field)?.message : undefined;

  const save = async () => {
    if (submitInFlight.current || busy || quickBusy) return;
    Keyboard.dismiss();
    setAttempted(true);
    submitInFlight.current = true;
    try {
      await onSubmit(form.getValues());
    } finally {
      submitInFlight.current = false;
    }
  };

  const fullAccess = can('items');

  return (
    <FormProvider {...form}>
      {/*
        ПЕРЕСМОТР (правка №19, EDIT-24, визуальный гейт). Форма рисует собственную
        прокрутку отдельно от `Screen`, поэтому нижний край безопасной зоны
        задаётся здесь: `edges` с `'bottom'` — кнопка «Сохранить заказ» в потоке
        и больше не упирается в системную шторку.
      */}
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.header}>
            <BackButton onPress={goBack} />
            <Text accessibilityRole="header" style={styles.title}>
              Редактирование заказа
            </Text>
          </View>

          <WizardHint>
            {fullAccess
              ? 'Клиент не меняется. Доступны срок, состав, скидка, доставка, повод и заметка.'
              : 'После выдачи доступны только повод и заметка.'}
          </WizardHint>

          {can('items') ? (
            <WizardItemsStep
              draft={draft}
              amounts={amounts}
              error={fieldError}
              productOpen={productOpen}
              onProductOpen={() => setProductOpen(true)}
              onProductClose={() => setProductOpen(false)}
              onQuickBusy={setQuickBusy}
            />
          ) : null}

          {can('due') || can('delivery') || can('discount') ? (
            <WizardDetailsStep
              draft={draft}
              amounts={amounts}
              error={fieldError}
              busy={busy || quickBusy}
              addresses={addresses}
              addressesLoading={addressesLoading}
              reasonSuggestions={can('reason') ? reasonSuggestions : []}
            />
          ) : (
            <WizardSection
              title="Повод и заметка"
              description="У выданного заказа можно изменить только повод и заметку."
            >
              <DraftField name="reason" label="Повод (необязательно)" disabled={busy} />
              <DraftField
                name="note"
                label="Заметка к заказу (необязательно)"
                multiline
                disabled={busy}
              />
            </WizardSection>
          )}

          <WizardError
            message={
              attempted && amounts.issues.length > 0 ? 'Проверьте отмеченные поля.' : undefined
            }
          />
          {!settingsLoaded ? <WizardHint>Загружаем настройки…</WizardHint> : null}

          <View style={styles.footer}>
            <Button
              title="Сохранить заказ"
              onPress={() => void save()}
              loading={busy}
              disabled={quickBusy}
              fullWidth
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </FormProvider>
  );
}

/** Оболочка с шапкой для состояний «загрузка/не найдено/закрыто». */
function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.header}>
          <BackButton onPress={goBack} />
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
        </View>
        {children}
      </View>
    </SafeAreaView>
  );
}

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
    scroll: { flex: 1 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.sm },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted },
    footer: { marginTop: spacing.md },
  });
