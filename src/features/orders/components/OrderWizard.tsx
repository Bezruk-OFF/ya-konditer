import { router, Stack, useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type Ref } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { RepositoryError } from '@/data/repositories/types';
import { selectClientOption } from '@/features/clients/clientsList';
import { useClientsStore } from '@/features/clients/CompositionProvider';
import {
  useAutoCollectReasonPreset,
  useClientAddresses,
  useReasonSuggestions,
} from '@/features/clients/hooks';
import { useStore } from 'zustand';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Sheet, SheetTriggerContext } from '@/ui/Sheet';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import { formatLongDate, startOfMonthDateOnly } from '@/lib/dates';
import { useOrdersService } from '../CompositionProvider';
import { useCalendarHolidays, useCreateOrder, useSettings, useToday } from '../hooks';
import {
  changeDraftClient,
  evaluateOrderDraft,
  initialWizardStep,
  newOrderDraft,
  nextWizardStep,
  orderWizardError,
  previousWizardStep,
  selectDraftAddress,
  WIZARD_STEPS,
  type OrderDraft,
  type WizardField,
  type WizardStep,
} from '../orderWizard';
import { WizardClientStep } from './wizard/WizardCatalog';
import { AmountRow, WizardError, WizardHint } from './wizard/WizardFields';
import { WizardDetailsStep, WizardItemsStep } from './wizard/WizardSteps';

export function OrderWizard({
  dueDate,
  clientId = null,
}: {
  dueDate: unknown;
  /** Клиент, известный заранее: заказ открыт из карточки клиента (дефект H). */
  clientId?: string | null;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  // Нижний inset нужен футеру, прижатому к низу экрана (EDIT-24 §3.2).
  const insets = useSafeAreaInsets();
  // Клиентские варианты — из того же кэша, что карточка и список клиентов.
  const clientsStore = useClientsStore();
  const clientOptions = useStore(clientsStore, (current) => current.options);
  const presetClient = selectClientOption(clientOptions, clientId);
  const [initialDraft] = useState(() => newOrderDraft(dueDate, new Date(), presetClient));
  const form = useForm<OrderDraft>({ defaultValues: initialDraft, shouldUnregister: false });
  const draft = useWatch({ control: form.control }) as OrderDraft;
  const [step, setStep] = useState<WizardStep>(() => initialWizardStep(presetClient));
  const [attempted, setAttempted] = useState<WizardStep[]>([]);
  const [saveError, setSaveError] = useState<string>();
  const [clientOpen, setClientOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [exitRequested, setExitRequested] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const repeatRemoval = useRef<(() => void) | null>(null);
  const submitInFlight = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const backTrigger = useRef<ComponentRef<typeof Pressable>>(null);
  const settings = useSettings();
  const today = useToday();
  const service = useOrdersService();
  const { submit, busy } = useCreateOrder();
  // Адресная книга выбранного клиента и подсказки повода — из клиентского
  // кэша: те же ключи, что в карточке клиента, поэтому данные не расходятся.
  const { addresses, isLoading: addressesLoading } = useClientAddresses(draft.client?.id);
  const reasonSuggestions = useReasonSuggestions();
  // ПЕРЕСМОТР (правка №6 EDIT-11, §5, вариант C): автосбор повода подчинён
  // настройке показа внутри хука — при выключенных подсказках запись не идёт.
  const saveReasonPreset = useAutoCollectReasonPreset();
  // Агрегат порога собирается из снимка настроек: три вызова ниже используют
  // один и тот же режим (процент или фиксированная сумма) без новых ключей кэша.
  const prepaymentThreshold = {
    mode: settings.values.prepayment_threshold_mode,
    percent: settings.values.prepayment_threshold,
    amount: settings.values.prepayment_threshold_amount,
  };
  const amounts = evaluateOrderDraft(draft, today, prepaymentThreshold);
  const isDirty = form.formState.isDirty;
  const saving = busy || quickBusy;

  // Выходные дни мастерской (правка №2 EDIT-7, §6.6): читаем тот же контракт,
  // что и календарь. Это ПОДСКАЗКА, а не запрет: `evaluateOrderDraft` и кнопка
  // «Сохранить заказ» не меняются, заказ на выходной сохраняется как обычно.
  const holidayDays = useCalendarHolidays(startOfMonthDateOnly(draft.dueDate));
  const isHoliday = holidayDays.has(draft.dueDate);

  // Клиент из маршрута может появиться уже после первого кадра (варианты ещё
  // не прочитаны). Тогда подставляем его один раз и открываем шаг изделий —
  // пока на шаге выбора клиента ничего не выбрано.
  const presetApplied = useRef(presetClient !== null);
  useEffect(() => {
    if (presetApplied.current || presetClient === null) return;
    presetApplied.current = true;
    form.setValue('client', presetClient, { shouldDirty: false });
    setStep((current) => (current === 0 ? 1 : current));
  }, [form, presetClient]);

  // Адрес по умолчанию клиента подставляется один раз на клиента, когда выбрана
  // доставка и адрес ещё не задан. Ручной выбор или правку текста не перебиваем:
  // повторно эффект для того же клиента не срабатывает.
  const autoAddressRef = useRef<string | null>(null);
  useEffect(() => {
    const clientId = draft.client?.id ?? null;
    if (clientId === null || draft.fulfillment !== 'delivery') return;
    if (autoAddressRef.current === clientId) return;
    if (addresses.length === 0) return;
    if (draft.delivery.addressId !== null || draft.delivery.addressText.trim() !== '') return;
    const preferred = addresses.find((address) => address.isDefault) ?? addresses[0];
    if (preferred === undefined) return;
    const next = selectDraftAddress(form.getValues(), preferred);
    // Подстановка адреса по умолчанию — не ввод пользователя: помечаем поля
    // заполненными, но не «грязными», иначе выход из мастера спрашивал бы
    // подтверждение сразу после выбора клиента.
    form.setValue('delivery.addressId', next.delivery.addressId, { shouldDirty: false });
    form.setValue('delivery.addressText', next.delivery.addressText, { shouldDirty: false });
    autoAddressRef.current = clientId;
  }, [
    addresses,
    draft.client?.id,
    draft.delivery.addressId,
    draft.delivery.addressText,
    draft.fulfillment,
    form,
  ]);

  const moveTo = useCallback((next: WizardStep) => {
    Keyboard.dismiss();
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  const askExit = useCallback((repeat?: () => void) => {
    Keyboard.dismiss();
    repeatRemoval.current = repeat ?? null;
    setExitRequested(true);
  }, []);
  const disablePrevention = usePreventRemove(
    !leaving && (saving || isDirty || step > 0 || clientOpen || productOpen || exitRequested),
    ({ repeat }) => {
      if (submitInFlight.current || saving) return;
      if (clientOpen) {
        setClientOpen(false);
        return;
      }
      if (productOpen) {
        setProductOpen(false);
        return;
      }
      if (exitRequested) {
        setExitRequested(false);
        return;
      }
      const previous = previousWizardStep(step);
      if (previous !== null) moveTo(previous);
      else askExit(repeat);
    },
  );
  const leave = useCallback(() => {
    setLeaving(true);
    disablePrevention();
    const repeat = repeatRemoval.current;
    if (repeat) repeat();
    else if (router.canGoBack()) router.back();
    else router.replace('/orders');
  }, [disablePrevention]);
  const back = useCallback(() => {
    if (saving || leaving || submitInFlight.current) return;
    const previous = previousWizardStep(step);
    if (previous !== null) moveTo(previous);
    else if (isDirty) askExit();
    else leave();
  }, [askExit, isDirty, leave, leaving, moveTo, saving, step]);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => subscription.remove();
    }, [back]),
  );
  const fieldError = (field: WizardField) =>
    amounts.issues.find((issue) => issue.field === field && attempted.includes(issue.step))
      ?.message;
  const advance = () => {
    const issues = evaluateOrderDraft(form.getValues(), today, prepaymentThreshold).issues;
    setAttempted((prior) => (prior.includes(step) ? prior : [...prior, step]));
    moveTo(nextWizardStep(step, issues));
  };
  const save = async () => {
    if (submitInFlight.current || saving) return;
    const evaluation = evaluateOrderDraft(form.getValues(), today, prepaymentThreshold);
    setAttempted([0, 1, 2]);
    if (!evaluation.input) {
      moveTo(evaluation.issues[0]?.step ?? 2);
      return;
    }
    Keyboard.dismiss();
    submitInFlight.current = true;
    setSaveError(undefined);
    try {
      const order = await submit(evaluation.input);
      if (!order) return;
      // Запоминаем непустой повод как вариант-подсказку. Сбой подсказки не
      // отменяет уже сохранённый заказ: молча пропускаем — это удобство,
      // а не часть данных заказа.
      //
      // ПЕРЕСМОТР (правка №6 EDIT-11, §5, вариант C): автосбор остаётся (решение
      // №7 STAGE-3-CLIENTS не удаляется), но подчиняется настройке показа —
      // выключенные подсказки гасят и запись (гейт внутри `saveReasonPreset`).
      if (order.reason !== null && order.reason.trim() !== '') {
        try {
          await saveReasonPreset(order.reason);
        } catch {
          // Подсказка не сохранилась — заказ всё равно уже записан.
        }
      }
      // Напоминания о сроке планируются после создания заказа (§8.3). Сбой
      // уведомлений не отменяет сохранённый заказ: сервис сам проглатывает
      // отказы ОС, а запись `notification_ids` идёт вне транзакции заказа.
      try {
        await service.reminders.syncOrder(order.id);
      } catch {
        // Заказ уже сохранён — напоминания досоздаст сверка при следующем старте.
      }
      // Preserve the originating tab beneath the new card. A direct link has
      // no prior tab, so the card's existing fallback returns to /orders.
      setLeaving(true);
      disablePrevention();
      router.replace({ pathname: '/order/[id]', params: { id: order.id } });
    } catch (error) {
      setSaveError(orderWizardError(error, 'заказ'));
      scroll.current?.scrollTo({ y: 0, animated: false });
      if (
        error instanceof RepositoryError &&
        (error.code === 'conflict' || error.code === 'not_found')
      ) {
        setRefreshKey((value) => value + 1);
        moveTo(0);
      }
    } finally {
      submitInFlight.current = false;
    }
  };

  return (
    <FormProvider {...form}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      {/*
        ПЕРЕСМОТР (правка №20, EDIT-27 §3.1). Единый паттерн форм: тело-ScrollView
        получает `flex:1` (сжимается под клавиатурой и прокручивается), а блок
        действия перенесён ВНУТРЬ скролла (эталон `ClientForm`/`ProductForm`/
        `RecipeForm`/`Sheet`). Раньше футер был фиксированным соседом ScrollView,
        а тело не сжималось — при клавиатуре «Итого»+«Далее» уезжали за край.
        Нижний inset безопасной зоны сохраняется (constraint `EDIT-24` §3.2): он
        отдан блоку действия как `paddingBottom: spacing.sm + insets.bottom`.
        Верхний/боковые края остаются у `SafeAreaView`.
      */}
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView
          style={styles.keyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            ref={scroll}
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.content}
          >
            <View style={styles.header}>
              <WizardBackButton onPress={back} disabled={saving} triggerRef={backTrigger} />
              <Text accessibilityRole="header" style={styles.title}>
                Новый заказ
              </Text>
            </View>
            <View
              style={styles.progress}
              accessibilityLabel={`Шаг ${step + 1} из 3. ${WIZARD_STEPS[step]}`}
            >
              <Text accessibilityLiveRegion="polite" style={styles.stepTitle}>
                Шаг {step + 1} из 3 · {WIZARD_STEPS[step]}
              </Text>
              <View style={styles.progressBars} accessible={false}>
                {WIZARD_STEPS.map((name, index) => (
                  <View key={name} style={[styles.bar, index <= step && styles.barActive]} />
                ))}
              </View>
            </View>
            <WizardError message={saveError} />
            {attempted.includes(step) && amounts.issues.some((issue) => issue.step === step) ? (
              <WizardError message="Проверьте отмеченные поля, чтобы продолжить." />
            ) : null}
            {step === 0 ? (
              <WizardClientStep
                client={draft.client}
                error={fieldError('client')}
                open={clientOpen}
                onOpenChange={setClientOpen}
                onQuickBusy={setQuickBusy}
                refreshKey={refreshKey}
                onSelect={(client) => {
                  const next = changeDraftClient(form.getValues(), client);
                  form.setValue('client', client, { shouldDirty: true });
                  form.setValue('delivery', next.delivery, { shouldDirty: true });
                }}
              />
            ) : null}
            {step === 1 ? (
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
            {step === 2 ? (
              <>
                <WizardDetailsStep
                  draft={draft}
                  amounts={amounts}
                  error={fieldError}
                  busy={saving}
                  addresses={addresses}
                  addressesLoading={addressesLoading}
                  reasonSuggestions={reasonSuggestions}
                  isHoliday={isHoliday}
                  holidayLabel={isHoliday ? formatLongDate(draft.dueDate) : null}
                />
                {settings.isError ? (
                  <Card muted>
                    <View style={styles.stack}>
                      <WizardError message="Не удалось загрузить настройку подсказки о предоплате." />
                      <WizardHint>
                        Показан ориентир по умолчанию. Сумму фактической оплаты можно указать
                        вручную.
                      </WizardHint>
                      <Button
                        title="Повторить загрузку настроек"
                        variant="secondary"
                        onPress={() => void settings.reload()}
                      />
                    </View>
                  </Card>
                ) : !settings.loaded ? (
                  <WizardHint>Загружаем настройку подсказки о предоплате…</WizardHint>
                ) : null}
              </>
            ) : null}
            {/* EDIT-27 §3.1: блок действия внутри скролла (единый паттерн форм). */}
            <View style={[styles.action, { paddingBottom: spacing.sm + insets.bottom }]}>
              {step > 0 ? <AmountRow label="Итого" value={amounts.totalAmount} emphasis /> : null}
              {busy ? (
                <Text accessibilityLiveRegion="polite" style={styles.message}>
                  Сохраняем заказ…
                </Text>
              ) : null}
              <Button
                title={step < 2 ? 'Далее' : 'Сохранить заказ'}
                onPress={step < 2 ? advance : () => void save()}
                loading={busy}
                disabled={quickBusy || leaving}
                fullWidth
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <SheetTriggerContext.Provider value={backTrigger}>
        <Sheet
          visible={exitRequested}
          title="Выйти из мастера?"
          onClose={() => setExitRequested(false)}
          footer={
            <>
              <Button title="Продолжить оформление" onPress={() => setExitRequested(false)} />
              <Button title="Выйти без сохранения" variant="danger" onPress={leave} />
            </>
          }
        >
          <WizardHint>
            Черновик заказа будет удалён. Клиенты и изделия, которые вы уже сохранили, останутся в
            справочниках.
          </WizardHint>
        </Sheet>
      </SheetTriggerContext.Provider>
    </FormProvider>
  );
}

/**
 * Кнопка «Назад» мастера (EDIT-21 §3.2): общий навигационный текст приложения
 * (как в карточке заказа и каталоге), а не кнопка-выбор `Choice`. Фокус шита
 * выхода восстанавливается через `triggerRef`.
 */
function WizardBackButton({
  onPress,
  disabled,
  triggerRef,
}: {
  onPress: () => void;
  disabled?: boolean;
  triggerRef?: Ref<ComponentRef<typeof Pressable>>;
}) {
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      ref={triggerRef}
      accessibilityRole="button"
      accessibilityLabel="Назад"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={hitSlopSize / 4}
      onPress={onPress}
      style={({ pressed }) => [styles.backButton, pressed && styles.backPressed]}
    >
      <Text style={styles.back}>Назад</Text>
    </Pressable>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    keyboard: { flex: 1 },
    /** EDIT-27 §3.1: тело-ScrollView сжимается под клавиатурой (был без `flex:1`). */
    scroll: { flex: 1 },
    content: {
      width: '100%',
      maxWidth: 720,
      alignSelf: 'center',
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    // EDIT-21 §3.2: «Назад» — как общая навигация (order/[id].tsx, catalog/index.tsx).
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    backButton: { minHeight: hitSlopSize, justifyContent: 'center', alignItems: 'flex-start' },
    backPressed: { opacity: 0.7 },
    title: {
      color: theme.palette.cocoa900,
      fontSize: fontSize.display,
      fontWeight: '700',
      flexShrink: 1,
    },
    progress: { gap: spacing.sm },
    stepTitle: { color: theme.palette.cocoa700, fontSize: fontSize.body, fontWeight: '600' },
    progressBars: { flexDirection: 'row', gap: spacing.sm },
    bar: {
      flex: 1,
      height: spacing.xs,
      backgroundColor: theme.palette.border,
      borderRadius: radius.pill,
    },
    barActive: { backgroundColor: theme.palette.cocoa500 },
    stack: { gap: spacing.md },
    /**
     * EDIT-27 §3.1: блок действия внутри скролла вместо фиксированного футера.
     * Нижний inset добавляется на месте с `insets.bottom` (constraint EDIT-24 §3.2).
     */
    action: { paddingTop: spacing.sm, gap: spacing.sm },
    message: { color: theme.palette.cocoa700, fontSize: fontSize.small },
  });
