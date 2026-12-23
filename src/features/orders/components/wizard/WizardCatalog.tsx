import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ClientOption } from '@/data/repositories/clients';
import type { ProductOption } from '@/data/repositories/products';
import { formatKopecks } from '@/domain/money';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Sheet, SheetTriggerContext } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import { useClientOptions, useProductOptions } from '../../hooks';
import { clientsQueryKey, productsQueryKey } from '../../keys';
import { nonNegativeDraftMoney, orderWizardError } from '../../orderWizard';
import { Choice, WizardError, WizardHint, WizardSection } from './WizardFields';

const SEARCH_LIMIT = 20;
const SEARCH_DELAY_MS = 220;

type SearchPhase = 'loading' | 'ready' | 'error';

function useCatalogSearch<T>(
  options: Record<string, T[]>,
  search: (query: string, limit: number) => Promise<void>,
  makeKey: (query: string, limit: number) => string,
  query: string,
  active: boolean,
  refreshKey = 0,
) {
  const term = query.trim();
  const key = makeKey(term, SEARCH_LIMIT);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    refreshKey: number;
    phase: SearchPhase;
  }>();
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(
      () => {
        void search(term, SEARCH_LIMIT).then(
          () => {
            if (current) setResult({ key, revision, refreshKey, phase: 'ready' });
          },
          () => {
            if (current) setResult({ key, revision, refreshKey, phase: 'error' });
          },
        );
      },
      term ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, term, key, revision, active, refreshKey]);
  const matching =
    result?.key === key && result.revision === revision && result.refreshKey === refreshKey;
  const phase =
    matching && !(result.phase === 'ready' && options[key] === undefined)
      ? result.phase
      : 'loading';
  return {
    options: phase === 'ready' ? (options[key] ?? []) : [],
    phase,
    retry: () => setRevision((n) => n + 1),
  };
}

function SearchOptions<T>({
  result,
  renderOption,
  emptyTitle,
  emptyDescription,
}: {
  result: { options: T[]; phase: SearchPhase; retry: () => void };
  renderOption: (item: T) => ReactNode;
  emptyTitle: string;
  emptyDescription: string;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  if (result.phase === 'loading')
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.palette.cocoa500} />
        <Text accessibilityLiveRegion="polite" style={styles.message}>
          Ищем в справочнике…
        </Text>
      </View>
    );
  if (result.phase === 'error')
    return (
      <View style={styles.stack}>
        <WizardError message="Не удалось загрузить справочник." />
        <Button title="Повторить поиск" variant="secondary" onPress={result.retry} />
      </View>
    );
  if (result.options.length === 0)
    return (
      <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.selected}>
          {emptyTitle}
        </Text>
        <WizardHint>{emptyDescription}</WizardHint>
      </View>
    );
  return (
    <View style={styles.stack}>
      {result.options.map(renderOption)}
      {result.options.length === SEARCH_LIMIT ? (
        <WizardHint>Уточните запрос, если нужного варианта нет в списке.</WizardHint>
      ) : null}
    </View>
  );
}

export function WizardClientStep({
  client,
  onSelect,
  error,
  refreshKey,
  open,
  onOpenChange,
  onQuickBusy,
}: {
  client: ClientOption | null;
  onSelect: (client: ClientOption) => void;
  error?: string;
  refreshKey: number;
  open: boolean;
  onOpenChange: (visible: boolean) => void;
  onQuickBusy: (busy: boolean) => void;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const { options, search, create } = useClientOptions();
  const [query, setQuery] = useState('');
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const result = useCatalogSearch(options, search, clientsQueryKey, query, !open, refreshKey);
  const openCreate = () => {
    Keyboard.dismiss();
    onOpenChange(true);
  };
  const close = () => onOpenChange(false);
  const accept = (selected: ClientOption) => {
    Keyboard.dismiss();
    onSelect(selected);
  };

  return (
    <WizardSection
      title="Кто заказал?"
      description="Найдите клиента по имени или телефону. Если его нет, добавьте в справочник."
    >
      {client ? (
        <View style={styles.stack}>
          <Text accessibilityLiveRegion="polite" style={styles.selected}>
            Выбран клиент: {client.name}
          </Text>
          {client.phone ? <WizardHint>{client.phone}</WizardHint> : null}
        </View>
      ) : null}
      <Field
        label="Поиск клиента"
        value={query}
        onChangeText={setQuery}
        placeholder="Имя или телефон"
        error={error}
      />
      <Choice label="Добавить клиента" onPress={openCreate} triggerRef={trigger} fullWidth />
      <SearchOptions
        result={result}
        emptyTitle="Клиенты не найдены"
        emptyDescription="Уточните поиск или нажмите «Добавить клиента»."
        renderOption={(option) => (
          <Choice
            key={option.id}
            label={option.name}
            secondary={option.phone ?? undefined}
            selected={client?.id === option.id}
            fullWidth
            onPress={() => accept(option)}
          />
        )}
      />
      <SheetTriggerContext.Provider value={trigger}>
        <CatalogSheet
          visible={open}
          kind="client"
          showForm
          onClose={close}
          onSaved={close}
          onBusy={onQuickBusy}
          create={async (name, phone) => {
            const created = await create({ name, phone: phone.trim() || undefined });
            accept(created);
            setQuery(created.name);
          }}
        />
      </SheetTriggerContext.Provider>
    </WizardSection>
  );
}

export function WizardProductSheet({
  visible,
  onClose,
  onSelect,
  onQuickBusy,
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (product: ProductOption) => void;
  onQuickBusy: (busy: boolean) => void;
}) {
  const { options, search, create } = useProductOptions();
  const [query, setQuery] = useState('');
  const [quick, setQuick] = useState(false);
  const result = useCatalogSearch(options, search, productsQueryKey, query, visible && !quick);
  const startQuick = () => {
    Keyboard.dismiss();
    setQuick(true);
  };
  const close = () => {
    setQuick(false);
    setQuery('');
    onClose();
  };
  const select = (product: ProductOption) => {
    Keyboard.dismiss();
    onSelect(product);
  };
  return (
    <CatalogSheet
      visible={visible}
      kind="product"
      showForm={quick}
      defaultName={query.trim()}
      onClose={close}
      onSaved={close}
      onBusy={onQuickBusy}
      create={async (name, _extra, basePrice) => select(await create({ name, basePrice }))}
    >
      <Field
        label="Поиск по названию"
        value={query}
        onChangeText={setQuery}
        placeholder="Например, Медовик"
      />
      <Button title="Добавить изделие в каталог" onPress={startQuick} variant="secondary" />
      <SearchOptions
        result={result}
        emptyTitle="Изделия не найдены"
        emptyDescription="Уточните поиск или нажмите «Добавить изделие в каталог»."
        renderOption={(option) => (
          <Choice
            key={option.id}
            label={option.name}
            secondary={formatKopecks(option.basePrice)}
            fullWidth
            onPress={() => {
              select(option);
              close();
            }}
          />
        )}
      />
    </CatalogSheet>
  );
}

type QuickFields = { name: string; extra: string };

function CatalogSheet({
  visible,
  kind,
  showForm,
  create,
  onClose,
  onSaved,
  onBusy,
  defaultName = '',
  children,
}: {
  visible: boolean;
  kind: 'client' | 'product';
  showForm: boolean;
  create: (name: string, extra: string, basePrice?: number) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
  onBusy: (busy: boolean) => void;
  defaultName?: string;
  children?: ReactNode;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const client = kind === 'client';
  const {
    control,
    getValues,
    reset,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<QuickFields>({
    defaultValues: { name: '', extra: '' },
  });
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible && showForm) reset({ name: defaultName, extra: '' });
  }, [visible, showForm, defaultName, reset]);

  const finish = async () => {
    if (inFlight.current) return;
    const { name: rawName, extra } = getValues();
    const name = rawName.trim();
    const basePrice = !client && extra.trim() ? nonNegativeDraftMoney(extra) : undefined;
    clearErrors();
    if (!name)
      setError('name', { message: client ? 'Введите имя клиента.' : 'Введите название изделия.' });
    if (basePrice === null)
      setError('extra', { message: 'Введите цену от 0 ₽ или оставьте поле пустым.' });
    if (!name || basePrice === null) return;
    Keyboard.dismiss();
    inFlight.current = true;
    setBusy(true);
    onBusy(true);
    try {
      await create(name, extra, basePrice);
      onSaved();
    } catch (error) {
      setError('root', { message: orderWizardError(error, client ? 'клиента' : 'изделие') });
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusy(false);
    }
  };
  return (
    <Sheet
      visible={visible}
      title={client ? 'Новый клиент' : showForm ? 'Новое изделие' : 'Выбрать изделие'}
      dismissible={!busy}
      onClose={() => {
        if (!inFlight.current) onClose();
      }}
      footer={
        showForm ? (
          <>
            <WizardError message={errors.root?.message} />
            {busy ? (
              <Text accessibilityLiveRegion="polite" style={styles.message}>
                Сохраняем…
              </Text>
            ) : null}
            <Button
              title={client ? 'Сохранить клиента' : 'Сохранить изделие'}
              loading={busy}
              onPress={() => void finish()}
            />
          </>
        ) : undefined
      }
    >
      {showForm ? (
        <>
          <WizardHint>Запись останется в справочнике, даже если заказ не сохранить.</WizardHint>
          <Controller
            control={control}
            name="name"
            render={({ field }) => (
              <Field
                label={client ? 'Имя клиента' : 'Название изделия'}
                required
                value={field.value}
                onChangeText={field.onChange}
                error={errors.name?.message}
                disabled={busy}
              />
            )}
          />
          <Controller
            control={control}
            name="extra"
            render={({ field }) => (
              <Field
                label={client ? 'Телефон (необязательно)' : 'Базовая цена, ₽ (необязательно)'}
                value={field.value}
                onChangeText={field.onChange}
                error={errors.extra?.message}
                disabled={busy}
                keyboardType={client ? 'phone-pad' : 'decimal-pad'}
              />
            )}
          />
        </>
      ) : (
        children
      )}
    </Sheet>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    stack: { gap: spacing.sm },
    loading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    message: { color: theme.palette.cocoa700, fontSize: fontSize.small, flexShrink: 1 },
    selected: { color: theme.palette.cocoa900, fontSize: fontSize.body, fontWeight: '700' },
  });
