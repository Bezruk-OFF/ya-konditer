import { router, Stack, useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ClientDetail } from '@/data/repositories/clients';
import { today as localToday } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { Sheet, SheetTriggerContext } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { clientWriteError } from '../clientMessages';
import {
  applyDraftEdit,
  draftFromDetail,
  emptyClientDraft,
  newDateDraft,
  newPhoneDraft,
  newSocialDraft,
  planClientWrite,
} from '../clientDraft';
import type { ClientDraft } from '../clientDraft';
import {
  clearClientDraft,
  clientDraftKey,
  clientDraftPolicy,
  keepClientDraftOnLeave,
  openClientDraft,
  saveClientDraft,
} from '../clientDraftStorage';
import {
  useAddressBook,
  useAutoCollectDateTitlePreset,
  useClientDetail,
  useDateTitleSuggestions,
  useReminderPermission,
  useSaveClient,
} from '../hooks';
import { AddressEditor, toAddressInput } from './form/AddressEditor';
import { DateEditor } from './form/DateEditor';
import { PhoneEditor } from './form/PhoneEditor';
import { ReasonPresetEditor } from './form/ReasonPresetEditor';
import { SocialEditor } from './form/SocialEditor';

/**
 * Форма создания и редактирования клиента (§3 `plans/STAGE-3-CLIENTS.md`).
 *
 * Один компонент обслуживает оба сценария: `clientId === null` — создание,
 * иначе — редактирование. Ключевое требование спецификации — **черновик
 * нового клиента**: незавершённый ввод сохраняется локально и переживает уход
 * с экрана и перезапуск приложения. Сделано так:
 *
 * - каждое изменение записывается в хранилище ([`clientDraftStorage`](../clientDraftStorage.ts))
 *   с небольшой задержкой, чтобы не дёргать диск на каждую букву;
 * - при монтировании форма поднимает сохранённый черновик **только при
 *   создании** ([`clientDraftPolicy`](../clientDraftStorage.ts)); при
 *   редактировании показывается последнее явно сохранённое значение карточки,
 *   а сохранённый прежней версией приложения черновик очищается — иначе
 *   брошенные правки «восставали» при повторном входе в карточку;
 * - после успешного сохранения черновик очищается, чтобы форма не «восстала».
 *
 * Показ черновика — производное значение, а не копия в состоянии: это держит
 * форму в одном источнике правды и убирает синхронизацию эффектом. Состоянием
 * остаётся только то, что действительно правил пользователь.
 *
 * Названия значимых дат — свободный текст с подсказками из сохранённых
 * вариантов (решения №7–№8): своего перечня поводов форма не навязывает.
 * Напоминание включает отдельный обработчик, который запрашивает разрешение
 * ОС в контексте первого включения; отказ не мешает сохранить дату.
 */

const AUTOSAVE_DELAY_MS = 400;

export type ClientFormProps = {
  /** `null` — создание нового клиента. */
  clientId: string | null;
  /** Куда вести после сохранения; по умолчанию возврат назад. */
  onSaved?: (id: string) => void;
  /** Возврат без сохранения. */
  onLeave: () => void;
};

/** Куда уходит черновик: новый — общий, при редактировании — свой на клиента. */
function draftKeyOf(clientId: string | null): string {
  return clientId === null ? clientDraftKey('new') : clientDraftKey(clientId);
}

export function ClientForm({ clientId, onSaved, onLeave }: ClientFormProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const { detail, isError, settled, reload } = useClientDetail(clientId ?? undefined);
  const suggestions = useDateTitleSuggestions();
  const { submit, busy } = useSaveClient();
  const permission = useReminderPermission();
  // Адресная книга — отдельный CRUD: правки адресов сохраняются сразу, а не
  // вместе с черновиком клиента (инвариант «ровно один основной» держит
  // репозиторий). Для нового клиента адреса появятся после его создания.
  const addressBook = useAddressBook(clientId);
  // ПЕРЕСМОТР (правка №6 EDIT-11, §5, вариант C): автосбор названий дат подчинён
  // настройке показа внутри хука — выключенные подсказки гасят и запись.
  const saveDateTitle = useAutoCollectDateTitlePreset();

  const key = draftKeyOf(clientId);
  const today = localToday();

  /** Правки пользователя; `null` — «ещё не правил», тогда показываем базу. */
  const [edited, setEdited] = useState<ClientDraft | null>(null);
  /**
   * Прочитанный черновик вместе с ключом, для которого он загружен.
   *
   * Ключ хранится рядом с данными, чтобы «загружено ли для текущего клиента»
   * было производным значением. Так эффект не вызывает `setState` синхронно
   * и не порождает каскадных рендеров.
   */
  const [loaded, setLoaded] = useState<{ key: string; draft: ClientDraft | null } | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();
  /** Ошибка адресной книги: правки сохраняются отдельно от формы клиента. */
  const [addressError, setAddressError] = useState<string | undefined>();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [exitRequested, setExitRequested] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const savingRef = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const backTrigger = useRef<ComponentRef<typeof Pressable>>(null);
  const savedById = useMemo(
    () => new Map((detail?.significantDates ?? []).map((record) => [record.id, record])),
    [detail],
  );

  // Открытие черновика. Для нового клиента поднимаем сохранённый ввод: он
  // переживает уход с экрана и перезапуск. Для редактирования черновик не
  // нужен — там показывается карточка, а legacy-черновик прежней версии
  // очищается, чтобы не «восстать» после обновления приложения.
  // `setLoaded` вызывается из асинхронного продолжения, а не синхронно в теле
  // эффекта.
  useEffect(() => {
    let cancelled = false;
    void openClientDraft(key, clientId).then((value) => {
      if (!cancelled) setLoaded({ key, draft: value });
    });
    return () => {
      cancelled = true;
    };
  }, [clientId, key]);

  const hydrated = loaded?.key === key;
  const stored = hydrated ? loaded.draft : null;

  // Черновик — производное значение: правки, сохранённый ввод или карточка.
  const draft = useMemo<ClientDraft>(() => {
    if (edited !== null) return edited;
    // Несохранённый черновик поднимаем только для НОВОГО клиента: при
    // редактировании показываем последнее явно сохранённое значение карточки,
    // иначе брошенные правки «восставали» при повторном входе (дефект этапа 5).
    if (clientDraftPolicy.liftStoredDraft(clientId) && stored !== null) return stored;
    if (clientId !== null && detail !== undefined) return draftFromDetail(detail);
    return emptyClientDraft();
  }, [clientId, detail, edited, stored]);

  // Автосохранение черновика с задержкой: диск не дёргается на каждую букву.
  // Ведётся только черновик НОВОГО клиента: незавершённый ввод при создании
  // переживает уход с экрана и перезапуск, а брошенные правки существующего
  // клиента хранить не нужно — при повторном входе показывается карточка.
  useEffect(() => {
    if (!hydrated || !clientDraftPolicy.autoSaveDraft(clientId)) return;
    const timer = setTimeout(() => {
      void saveClientDraft(key, draft);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [clientId, draft, hydrated, key]);

  // Первая правка ложится поверх показанного черновика (`draft`), а не поверх
  // пустого: иначе патч стёр бы имя, телефоны и даты из карточки (дефект E).
  const update = useCallback(
    (patch: (current: ClientDraft) => ClientDraft) => {
      setEdited((current) => applyDraftEdit(draft, current, patch));
    },
    [draft],
  );

  const original: ClientDetail | null = clientId === null ? null : (detail ?? null);
  const { issues } = planClientWrite(draft, original);

  const fieldError = useCallback(
    (field: string) =>
      attempted ? issues.find((issue) => issue.field === field)?.message : undefined,
    [attempted, issues],
  );
  const issueFor = useCallback(
    (prefix: string, field: string) =>
      attempted ? issues.find((issue) => issue.field === `${prefix}.${field}`)?.message : undefined,
    [attempted, issues],
  );

  const isDirty = !isSameDraft(draft, emptyClientDraft());

  const leave = useCallback(() => {
    setLeaving(true);
    onLeave();
  }, [onLeave]);

  const askExit = useCallback(() => setExitRequested(true), []);

  const disablePrevention = usePreventRemove(!leaving && (isDirty || busy), () => {
    if (savingRef.current || busy) return;
    if (exitRequested) {
      setExitRequested(false);
      return;
    }
    askExit();
  });

  const finish = useCallback(
    (id: string) => {
      setLeaving(true);
      disablePrevention();
      if (onSaved !== undefined) onSaved(id);
      else if (router.canGoBack()) router.back();
      else router.replace('/clients');
    },
    [disablePrevention, onSaved],
  );

  /**
   * Сохраняет названия значимых дат как подсказки (решение №8).
   *
   * Проходим по уникальным непустым названиям формы: повторное сохранение
   * варианта лишь поднимает его в подсказках — дубликатов репозиторий не
   * создаёт. Ошибка подсказки не валит уже сохранённого клиента.
   */
  const rememberDateTitles = useCallback(
    async (current: ClientDraft) => {
      // Вариант C (§5): при выключенном показе подсказок реестр не наполняется —
      // гейт внутри `saveDateTitle`. Историю клиента это не затрагивает.
      const titles = new Set(
        current.dates.map((row) => row.title.trim()).filter((title) => title !== ''),
      );
      for (const title of titles) {
        try {
          await saveDateTitle(title);
        } catch {
          // Подсказка не сохранилась — клиент всё равно уже записан.
        }
      }
    },
    [saveDateTitle],
  );

  /** Проводит мутацию адресной книги, показывая понятную ошибку при сбое. */
  const withAddressError = useCallback(async (action: () => Promise<void>) => {
    setAddressError(undefined);
    try {
      await action();
    } catch (caught) {
      setAddressError(clientWriteError(caught));
    }
  }, []);

  const save = async () => {
    if (savingRef.current || busy) return;
    setAttempted(true);

    const evaluation = planClientWrite(draft, original);
    if (evaluation.plan === null) {
      scroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }

    savingRef.current = true;
    setSaveError(undefined);
    try {
      const outcome = await submit(clientId, draft, original);
      if (outcome === undefined) return;
      // Названия значимых дат становятся подсказками для будущих записей
      // (решение №8). Сбой подсказки не отменяет уже сохранённого клиента:
      // молча пропускаем — это удобство, а не часть данных.
      await rememberDateTitles(draft);
      await clearClientDraft(key);
      if (outcome.warnings.length > 0) {
        // Дата сохранена: предупреждение о напоминании не блокирует выход,
        // но кондитер должен о нём узнать.
        setWarnings(outcome.warnings);
      }
      finish(outcome.result.id);
    } catch (caught) {
      setSaveError(clientWriteError(caught));
      scroll.current?.scrollTo({ y: 0, animated: false });
      if (clientId !== null) void reload();
    } finally {
      savingRef.current = false;
    }
  };

  const back = useCallback(() => {
    if (savingRef.current || busy || leaving) return;
    if (isDirty) askExit();
    else leave();
  }, [askExit, busy, isDirty, leave, leaving]);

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

  /**
   * Включение напоминания.
   *
   * Разрешение ОС запрашивается **в контексте первого включения** (§5): отказ
   * не мешает сохранить дату — переключатель остаётся включённым, а кондитер
   * получает понятное предупреждение.
   */
  const enableReminder = useCallback(
    async (rowKey: string) => {
      const granted = await permission.request();
      update((current) => ({
        ...current,
        dates: current.dates.map((row) =>
          row.key === rowKey ? { ...row, reminderEnabled: true } : row,
        ),
      }));
      setWarnings(
        granted
          ? []
          : [
              'Разрешение на уведомления не выдано. Дата сохранится, но напоминание не сработает — его можно включить в настройках устройства.',
            ],
      );
    },
    [permission, update],
  );

  const disableReminder = useCallback(
    (rowKey: string) => {
      update((current) => ({
        ...current,
        dates: current.dates.map((row) =>
          row.key === rowKey ? { ...row, reminderEnabled: false } : row,
        ),
      }));
    },
    [update],
  );

  const title = clientId === null ? 'Новый клиент' : 'Клиент';
  const showLoading = clientId !== null && !hydrated;
  const notFound = clientId !== null && hydrated && settled && detail === undefined && !isError;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.content}
        >
          <View style={styles.header}>
            <Pressable
              ref={backTrigger}
              accessibilityRole="button"
              accessibilityLabel="Назад"
              hitSlop={8}
              onPress={back}
              disabled={busy}
            >
              <Text style={styles.back}>Назад</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          </View>

          {saveError !== undefined ? (
            <Card muted>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось сохранить
              </Text>
              <Text style={styles.text}>{saveError}</Text>
            </Card>
          ) : null}

          {addressError !== undefined ? (
            <Card muted>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Адрес не сохранён
              </Text>
              <Text style={styles.text}>{addressError}</Text>
            </Card>
          ) : null}

          {warnings.length > 0 ? (
            <Card muted>
              {warnings.map((warning) => (
                <Text key={warning} accessibilityRole="alert" style={styles.warning}>
                  {warning}
                </Text>
              ))}
            </Card>
          ) : null}

          {showLoading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Загружаем клиента…
            </Text>
          ) : isError ? (
            <EmptyState
              title="Не удалось загрузить клиента"
              description="Локальная база не ответила. Ввод можно повторить."
              actionTitle="Повторить"
              onAction={() => void reload()}
            />
          ) : notFound ? (
            <EmptyState
              title="Клиент не найден"
              description="Возможно, ссылка устарела или клиент удалён."
              actionTitle="К списку клиентов"
              onAction={leave}
            />
          ) : (
            <>
              <Card>
                <Field
                  label="Имя клиента"
                  required
                  value={draft.name}
                  onChangeText={(value) => update((current) => ({ ...current, name: value }))}
                  placeholder="Мария Иванова или ООО «Сладкое»"
                  hint="Как удобно называть клиента в списке заказов."
                  error={fieldError('name')}
                />

                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Юрлицо</Text>
                  <Switch
                    accessibilityLabel="Клиент — юридическое лицо"
                    value={draft.customerType === 'legal'}
                    onValueChange={(value) =>
                      update((current) => ({
                        ...current,
                        customerType: value ? 'legal' : 'individual',
                      }))
                    }
                  />
                </View>
                <Text style={styles.hint}>
                  Влияет на подсказку ставки налога для новых заказов. Существующие заказы не
                  меняются.
                </Text>

                <Field
                  label="Заметка"
                  value={draft.note}
                  onChangeText={(value) => update((current) => ({ ...current, note: value }))}
                  placeholder="Вкусы, аллергии, пожелания"
                  multiline
                  hint="Видят только вы. Помогает помнить детали о клиенте."
                />
              </Card>

              <PhoneEditor
                rows={draft.phones}
                errorAt={(index) => issueFor(`phones.${index}`, 'phone')}
                onChange={(rowKey, phone) =>
                  update((current) => ({
                    ...current,
                    phones: current.phones.map((row) =>
                      row.key === rowKey ? { ...row, phone } : row,
                    ),
                  }))
                }
                onRemove={(rowKey) =>
                  update((current) => ({
                    ...current,
                    phones: current.phones.filter((row) => row.key !== rowKey),
                  }))
                }
                onPrefer={(rowKey) =>
                  update((current) => ({
                    ...current,
                    phones: current.phones.map((row) => ({
                      ...row,
                      isPreferred: row.key === rowKey,
                    })),
                  }))
                }
                onAdd={() =>
                  update((current) => ({
                    ...current,
                    phones: [
                      ...current.phones,
                      newPhoneDraft(nextRowKey('phone'), current.phones.length === 0),
                    ],
                  }))
                }
              />

              <SocialEditor
                rows={draft.socials}
                errorAt={(index, field) => issueFor(`socials.${index}`, field)}
                onChange={(rowKey, field, value) =>
                  update((current) => ({
                    ...current,
                    socials: current.socials.map((row) =>
                      row.key === rowKey ? { ...row, [field]: value } : row,
                    ),
                  }))
                }
                onRemove={(rowKey) =>
                  update((current) => ({
                    ...current,
                    socials: current.socials.filter((row) => row.key !== rowKey),
                  }))
                }
                onAdd={() =>
                  update((current) => ({
                    ...current,
                    socials: [...current.socials, newSocialDraft(nextRowKey('social'))],
                  }))
                }
              />

              <DateEditor
                rows={draft.dates}
                suggestions={suggestions}
                today={today}
                savedById={savedById}
                errorAt={(index, field) =>
                  issueFor(`dates.${index}`, field === 'days' ? 'reminderDaysBefore' : field)
                }
                onChange={(rowKey, patch) =>
                  update((current) => ({
                    ...current,
                    dates: current.dates.map((row) =>
                      row.key === rowKey ? { ...row, ...patch } : row,
                    ),
                  }))
                }
                onRemove={(rowKey) =>
                  update((current) => ({
                    ...current,
                    dates: current.dates.filter((row) => row.key !== rowKey),
                  }))
                }
                onAdd={() =>
                  update((current) => ({
                    ...current,
                    dates: [...current.dates, newDateDraft(nextRowKey('date'))],
                  }))
                }
                onEnableReminder={(rowKey) => void enableReminder(rowKey)}
                onDisableReminder={disableReminder}
              />

              <AddressEditor
                addresses={addressBook.addresses}
                disabled={clientId === null}
                busy={addressBook.busy}
                isLoading={addressBook.isLoading}
                onCreate={(draft) =>
                  void withAddressError(() => addressBook.createAddress(toAddressInput(draft)))
                }
                onUpdate={(addressId, draft) =>
                  void withAddressError(() =>
                    addressBook.updateAddress(addressId, toAddressInput(draft)),
                  )
                }
                onRemove={(addressId) =>
                  void withAddressError(() => addressBook.removeAddress(addressId))
                }
                onSetDefault={(addressId) =>
                  void withAddressError(() => addressBook.setDefaultAddress(addressId))
                }
              />

              <ReasonPresetEditor />

              <Button
                title={clientId === null ? 'Сохранить клиента' : 'Сохранить изменения'}
                onPress={() => void save()}
                loading={busy}
                disabled={permission.busy || leaving || addressBook.busy}
                fullWidth
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <SheetTriggerContext.Provider value={backTrigger}>
        <Sheet
          visible={exitRequested}
          title="Выйти из формы?"
          onClose={() => setExitRequested(false)}
          footer={
            <>
              <Button title="Продолжить заполнение" onPress={() => setExitRequested(false)} />
              <Button
                title="Выйти к списку"
                variant="danger"
                onPress={() => {
                  setExitRequested(false);
                  // Для нового клиента ввод досохраняется как черновик (он
                  // переживает уход и перезапуск); для редактирования черновик
                  // не пишется — правки без сохранения не должны «восставать».
                  void keepClientDraftOnLeave(key, draft, clientId).then(leave);
                }}
              />
            </>
          }
        >
          <Text style={styles.text}>
            {clientId === null
              ? 'Черновик сохранится автоматически: при следующем открытии формы ввод останется на месте.'
              : 'Правки без сохранения не применятся: при следующем открытии покажем последние сохранённые данные.'}
          </Text>
        </Sheet>
      </SheetTriggerContext.Provider>
    </SafeAreaView>
  );
}

/** Совпадают ли черновики по объёму: нужно для «пустой или начатый». */
function isSameDraft(left: ClientDraft, right: ClientDraft): boolean {
  return (
    left.name === right.name &&
    left.customerType === right.customerType &&
    left.note === right.note &&
    left.phones.length === right.phones.length &&
    left.socials.length === right.socials.length &&
    left.dates.length === right.dates.length
  );
}

/** Уникальный ключ новой строки формы: `id` появится только после сохранения. */
function nextRowKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    keyboard: { flex: 1 },
    content: {
      width: '100%',
      maxWidth: 720,
      alignSelf: 'center',
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: {
      flexShrink: 1,
      fontSize: fontSize.display,
      fontWeight: '700',
      color: theme.palette.cocoa900,
    },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    warning: { fontSize: fontSize.small, color: theme.palette.warning, lineHeight: 20 },
    text: { fontSize: fontSize.body, color: theme.palette.cocoa900, lineHeight: 22 },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: 44,
      marginTop: spacing.md,
    },
    switchLabel: { flexShrink: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
  });
