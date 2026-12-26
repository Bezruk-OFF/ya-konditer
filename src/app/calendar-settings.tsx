import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { RepositoryError } from '@/data/repositories/types';
import { shiftCalendarMonth } from '@/features/orders/calendar';
import {
  CalendarLoadLegend,
  CalendarLoadSwatch,
} from '@/features/orders/components/CalendarLoadLegend';
import { useOrdersStore } from '@/features/orders/CompositionProvider';
import {
  useCalendarHolidays,
  useSettings,
  useToggleCalendarHoliday,
} from '@/features/orders/hooks';
import { formatLongDate, startOfMonthDateOnly, today as localToday } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { DatePicker } from '@/ui/DatePicker';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Настройки календаря» (правка №2 EDIT-7, §4.1 и §5).
 *
 * Тонкий маршрут вне таб-бара, сосед `/profile`: пять вкладок сохраняются (§2 п. 6).
 * Сюда перенесены из других экранов блоки, которые не касаются ежедневной работы:
 *
 * 1. **дневной лимит** — целиком карточка из [`profile.tsx`](profile.tsx:283)
 *    вместе с разбором ввода и обоими ключами настроек;
 * 2. **значимые даты** — переключатель с [`calendar.tsx`](<(tabs)/calendar.tsx:246>)
 *    плюс превью-пример ячейки: слой подсветки в самом календаре сохранён;
 * 3. **выходные дни** — справочник конкретных дат (блок D): данные читаются
 *    готовым контрактом `useCalendarHolidays` / `useToggleCalendarHoliday`,
 *    новых запросов экран не заводит;
 * 4. **подсказки о лимите** — перенесённый текст с экрана календаря;
 * 5. **легенда загрузки** — точка развилки R1 (§8).
 *
 *    **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 3, требование B4).** Прежнее решение «легенда —
 *    самостоятельная секция `LoadLegendSection` с заголовком» не удалено молча,
 *    а заменено: содержимое легенды перенесено ВНУТРЬ секции «Дневной лимит» и
 *    присоединено внизу блока — сразу под переключателем «Показывать лимит в
 *    календаре». Отдельной секции «Обозначения загрузки» больше нет. Оба варианта
 *    Оба варианта R1 сохранены структурно: тот же компонент [`CalendarLoadLegend`]
 *    стоит здесь в полном виде (`variant="full"`), а компактный «вариант 2»
 *    по-прежнему показывается под сеткой календаря по [`LOAD_LEGEND_ON_CALENDAR`].
 *    **ПЕРЕСМОТР (правка №11, EDIT-16 §4.2 + визуальный гейт):** с сетки убрана
 *    только подсказка «Под датой…»; сама легенда оставлена.
 *    Видимость — по значению `daily_order_limit_enabled` (B5): легенда скрыта,
 *    когда лимит выключен, и появляется, когда включён.
 *
 * Логика денег, баланса и статусов здесь не считается: экран только пишет
 * настройки и справочник выходных.
 */

/** Версия поведения, перенесённого без изменений из `profile.tsx`. */
const SIGNIFICANT_KEY = 'calendar_significant_dates_enabled' as const;

/**
 * Три группы видимости заказов в календаре (правка №29 EDIT-29, §3.6).
 *
 * Ровно три ключа — по одному на группу статусов домена
 * ([`calendarStatusGroup()`](../domain/orderStatus.ts:150)): «В работе» (активные
 * `new`/`confirmed`/`in_progress`/`ready`), «Выданные» (`delivered`),
 * «Отменённые» (`cancelled`). Шесть технических статусов в UI не выносятся —
 * иначе появился бы второй словарь статусов. Дефолт всех трёх — `true`
 * (поведение EDIT-16: видны все статусы).
 */
const CALENDAR_STATUS_TOGGLES = [
  {
    key: 'calendar_status_active_enabled',
    label: 'В работе',
    hint: 'Заказы, которые ещё не выданы и не отменены. Их число определяет загрузку дня.',
  },
  {
    key: 'calendar_status_delivered_enabled',
    label: 'Выданные',
    hint: 'Завершённые заказы — история. На загрузку дня не влияют.',
  },
  {
    key: 'calendar_status_cancelled_enabled',
    label: 'Отменённые',
    hint: 'Отменённые заказы — история. На загрузку дня не влияют.',
  },
] as const satisfies readonly {
  key:
    | 'calendar_status_active_enabled'
    | 'calendar_status_delivered_enabled'
    | 'calendar_status_cancelled_enabled';
  label: string;
  hint: string;
}[];

/**
 * Разбирает ввод дневного лимита.
 *
 * ПЕРЕНЕСЕНО из [`profile.tsx`](profile.tsx:94) без изменения поведения
 * (правка №2, §8 п. 8): правило осталось прежним — положительное безопасное
 * целое, только цифры без знака. Живёт здесь, потому что блок лимита переехал
 * в настройки календаря, и второй копии правила быть не должно.
 */
function parseDailyLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

/** Сообщение о результате правки настройки: текст и его смысл. */
interface SettingsMessage {
  text: string;
  tone: 'success' | 'danger';
}

/** Понятное сообщение об ошибке записи, различая её по коду репозитория. */
function writeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof RepositoryError) {
    switch (error.code) {
      case 'validation':
        return 'Проверьте введённые данные: значение не принято.';
      case 'storage':
        return 'Локальная база не ответила. Ввод сохранён — попробуйте сохранить ещё раз.';
      default:
        return fallback;
    }
  }
  return fallback;
}

export default function CalendarSettingsScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Настройки календаря
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Настройки календаря хранятся в локальной базе на Android: Expo Go, эмулятор или установленная сборка. Web — режим предпросмотра вёрстки."
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <CalendarSettingsContent />;
}

function CalendarSettingsContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const settings = useSettings();
  const api = useOrdersStore();
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/calendar');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Button title="Назад" variant="ghost" onPress={goBack} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          Настройки календаря
        </Text>
        <Text style={styles.subtitle}>
          Дневной лимит, значимые даты клиентов и выходные дни мастерской
        </Text>

        <DailyLimitSection settings={settings} api={api} />
        <SignificantDatesSection settings={settings} api={api} />
        <CalendarStatusSection settings={settings} api={api} />
        <HolidaysSection />
        <LimitHintsSection settings={settings} />
      </ScrollView>
    </SafeAreaView>
  );
}

/** Раздел «Дневной лимит» — перенесённый блок из профиля. */
function DailyLimitSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // Черновик поля лимита: `null` — «пользователь ещё не правил», тогда
  // показывается значение из общего снимка настроек.
  const [editedLimit, setEditedLimit] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [busy, setBusy] = useState(false);

  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета Switch — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const limit = settings.values.daily_order_limit;
  const enabled = settings.values.daily_order_limit_enabled;
  const limitDraft = editedLimit ?? String(limit);

  const saveLimit = async () => {
    if (busy) return;
    const parsed = parseDailyLimit(limitDraft);
    if (parsed === null) {
      setLimitError('Введите целое число больше нуля — например, 3.');
      setMessage(null);
      return;
    }
    setLimitError(null);
    setBusy(true);
    try {
      await api.setSetting('daily_order_limit', parsed);
      setEditedLimit(null);
      setMessage({ text: 'Дневной лимит сохранён.', tone: 'success' });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось сохранить лимит. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.setSetting('daily_order_limit_enabled', next);
      setMessage({
        text: next
          ? 'Дневной лимит включён: календарь показывает категории и свободные места.'
          : 'Дневной лимит выключен: календарь показывает только число заказов.',
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось изменить переключатель. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Дневной лимит">
      {settings.isError ? (
        <Card muted>
          <Text accessibilityRole="alert" style={styles.errorTitle}>
            Не удалось загрузить настройки
          </Text>
          <Text style={styles.body}>
            Локальная база не ответила. Проверьте устройство и повторите чтение.
          </Text>
          <Button
            title="Повторить загрузку"
            variant="secondary"
            onPress={() => void settings.reload()}
            style={styles.inlineAction}
          />
        </Card>
      ) : !settings.loaded ? (
        <Card muted>
          <Text style={styles.body}>Загружаем настройки…</Text>
        </Card>
      ) : (
        <Card>
          <Field
            label="Дневной лимит заказов"
            value={limitDraft}
            onChangeText={(text) => {
              setEditedLimit(text);
              if (limitError !== null) setLimitError(null);
            }}
            keyboardType="number-pad"
            error={limitError ?? undefined}
            hint="Сколько заказов в день вы считаете комфортной загрузкой. Лимит только подсказывает — он не запрещает сохранять заказы."
            disabled={busy}
            placeholder="Например, 3"
          />
          <Button
            title="Сохранить лимит"
            onPress={() => void saveLimit()}
            loading={busy}
            fullWidth
            style={styles.inlineAction}
          />

          <View style={styles.switchRow}>
            <View style={styles.switchTextBlock}>
              <Text style={styles.switchLabel}>Показывать лимит в календаре</Text>
              <Text style={styles.switchHint}>
                {enabled
                  ? 'Включено: категории загрузки и свободные места.'
                  : 'Выключено: только число заказов. Значение лимита сохраняется.'}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Дневной лимит в календаре"
              accessibilityHint="Включение показывает категории загрузки и свободные места"
              accessibilityRole="switch"
              accessibilityState={{ checked: enabled, busy }}
              disabled={busy}
              value={enabled}
              onValueChange={(next) => void toggleEnabled(next)}
              trackColor={{ false: theme.palette.borderStrong, true: theme.palette.caramelSoft }}
              thumbColor={enabled ? theme.palette.caramel : theme.palette.surface}
            />
          </View>

          {message !== null ? (
            <Text
              accessibilityRole={message.tone === 'danger' ? 'alert' : undefined}
              accessibilityLiveRegion="polite"
              style={message.tone === 'danger' ? styles.messageDanger : styles.messageSuccess}
            >
              {message.text}
            </Text>
          ) : null}

          {/*
            Легенда загрузки — внутри блока «Дневной лимит» (B4, РЕВИЗИЯ 3),
            сразу под переключателем «Показывать лимит в календаре».
            Видимость — по тому же значению `daily_order_limit_enabled`, что и у
            переключателя (B5): при выключенном лимите легенда скрыта, потому что
            календарь тогда показывает только число заказов без категорий.
          */}
          {enabled ? (
            <View style={styles.legendBlock}>
              <Text style={styles.body}>
                Метки под датой показывают, сколько заказов уже стоит на день и есть ли свободные
                места.
              </Text>
              <View style={styles.legendRow}>
                <CalendarLoadLegend variant="full" />
              </View>
              <View style={styles.preview}>
                <CalendarLoadSwatch category="full" />
                <Text style={styles.previewCaption}>
                  Пример: «◆» — день заполнен под лимит, свободных мест нет.
                </Text>
              </View>
            </View>
          ) : null}
        </Card>
      )}
    </Section>
  );
}

/** Раздел «Значимые даты» — перенесённый переключатель с календаря + превью (§2 п. 11). */
function SignificantDatesSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета Switch — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = settings.values[SIGNIFICANT_KEY];

  // Запись флага — как у соседних булевых настроек: оптимистичной подмены нет,
  // значение появляется из общего снимка после успешной записи.
  const toggle = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.setSetting(SIGNIFICANT_KEY, next);
    } catch {
      setError('Не удалось изменить переключатель. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Значимые даты">
      <Card>
        <View style={styles.switchRow}>
          <View style={styles.switchTextBlock}>
            <Text style={styles.switchLabel}>Значимые даты клиентов</Text>
            <Text style={styles.switchHint}>
              {enabled
                ? 'Включено: в календаре видны дни со значимыми датами клиентов.'
                : 'Выключено: календарь показывает только заказы.'}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Значимые даты клиентов в календаре"
            accessibilityHint="Включает подсветку дней со значимыми датами и список дат выбранного дня"
            accessibilityRole="switch"
            accessibilityState={{ checked: enabled, busy }}
            disabled={busy}
            value={enabled}
            onValueChange={(next) => void toggle(next)}
            trackColor={{ false: theme.palette.borderStrong, true: theme.palette.caramelSoft }}
            thumbColor={enabled ? theme.palette.caramel : theme.palette.surface}
          />
        </View>
        {error !== null ? (
          <Text accessibilityRole="alert" style={styles.messageDanger}>
            {error}
          </Text>
        ) : null}

        {/* Превью-пример: статичная ячейка с маркером значимой даты. */}
        <View style={styles.preview}>
          <View style={styles.previewCell} accessible={false} aria-hidden>
            <Text style={styles.previewNumber}>15</Text>
            <View style={styles.significantMarker} />
          </View>
          <Text style={styles.previewCaption}>
            Так выглядит день со значимой датой: под номером дня — прохладная полоска-маркер.
            Значимые даты заводятся в карточке клиента.
          </Text>
        </View>
      </Card>
    </Section>
  );
}

/**
 * Раздел «Какие заказы показывать» — три переключателя видимости групп статусов
 * (правка №29 EDIT-29, §3.6 и §4.1).
 *
 * Значения читаются из общего снимка настроек (`settings.values.*`), запись идёт
 * через существующий [`api.setSetting`](../features/orders/store.ts:573) — второго
 * источника правды нет, локального черновика-состояния не заводится (как у
 * «Значимых дат»). Скрытый вид только убирается из календаря — сами заказы и их
 * данные не удаляются; при полностью выключенных видах блокировки нет
 * (§2 решение 6). Ошибка записи показывается тем же способом, что у соседних
 * секций.
 */
function CalendarStatusSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета Switch — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Запись флага — как у соседних булевых настроек: оптимистичной подмены нет,
  // значение появляется из общего снимка после успешной записи.
  const toggle = async (key: (typeof CALENDAR_STATUS_TOGGLES)[number]['key'], next: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.setSetting(key, next);
    } catch {
      setError('Не удалось изменить переключатель. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Какие заказы показывать">
      <Card>
        <Text style={styles.body}>
          Выключенный вид просто скрывается из календаря — заказы и их данные не удаляются.
        </Text>
        {CALENDAR_STATUS_TOGGLES.map((toggle_) => {
          const enabled = settings.values[toggle_.key];
          return (
            <View key={toggle_.key} style={styles.switchRow}>
              <View style={styles.switchTextBlock}>
                <Text style={styles.switchLabel}>{toggle_.label}</Text>
                <Text style={styles.switchHint}>{toggle_.hint}</Text>
              </View>
              <Switch
                accessibilityLabel={`Показывать «${toggle_.label}» в календаре`}
                accessibilityHint={toggle_.hint}
                accessibilityRole="switch"
                accessibilityState={{ checked: enabled, busy }}
                disabled={busy}
                value={enabled}
                onValueChange={(next) => void toggle(toggle_.key, next)}
                trackColor={{ false: theme.palette.borderStrong, true: theme.palette.caramelSoft }}
                thumbColor={enabled ? theme.palette.caramel : theme.palette.surface}
              />
            </View>
          );
        })}
        {error !== null ? (
          <Text accessibilityRole="alert" style={styles.messageDanger}>
            {error}
          </Text>
        ) : null}
      </Card>
    </Section>
  );
}

/** Раздел «Выходные дни» — справочник конкретных дат (блок D). */
function HolidaysSection() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const today = localToday();
  const [anchor, setAnchor] = useState<DateOnly>(() => startOfMonthDateOnly(today));
  const [editedDate, setEditedDate] = useState<DateOnly | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const { submit, busy } = useToggleCalendarHoliday();

  // Данные — готовый контракт: множество дат видимого месяца для подсветки.
  const holidayDays = useCalendarHolidays(anchor);
  const chosenDate = editedDate ?? today;
  const inAnchorMonth = useMemo(
    () => [...holidayDays].filter((date) => startOfMonthDateOnly(date) === anchor).sort(),
    [holidayDays, anchor],
  );

  const apply = async (date: DateOnly, isHoliday: boolean) => {
    setMessage(null);
    try {
      await submit(date, isHoliday);
      setMessage({
        text: isHoliday
          ? `${formatLongDate(date)} отмечен как выходной.`
          : `${formatLongDate(date)} больше не выходной.`,
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось сохранить выходной. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    }
  };

  return (
    <Section title="Выходные дни">
      <Card>
        <Text style={styles.body}>
          Выходной — это конкретная дата (например, 1 января), а не «каждая суббота». В календаре
          такой день подсвечивается, а мастер заказа предупреждает при выборе этой даты.
        </Text>

        <DatePicker
          label="Дата выходного"
          value={chosenDate}
          disabled={busy}
          onChange={(date) => {
            setEditedDate(date);
            setAnchor(startOfMonthDateOnly(date));
          }}
        />
        <Button
          title="Отметить как выходной"
          onPress={() => void apply(chosenDate, true)}
          loading={busy}
          fullWidth
          style={styles.inlineAction}
        />
        <Text style={styles.note}>Выходной — подсказка, заказ на эту дату сохранить можно.</Text>

        <View style={styles.monthBar}>
          <MonthNavButton
            label="Предыдущий месяц"
            glyph="‹"
            onPress={() => setAnchor(shiftCalendarMonth(anchor, -1))}
          />
          <Text style={styles.monthLabel}>{formatLongDate(anchor)}</Text>
          <MonthNavButton
            label="Следующий месяц"
            glyph="›"
            onPress={() => setAnchor(shiftCalendarMonth(anchor, 1))}
          />
        </View>

        {inAnchorMonth.length === 0 ? (
          <EmptyState
            title="В этом месяце выходных нет"
            description="Выберите дату выше и нажмите «Отметить как выходной» — день появится здесь и подсветится в календаре."
            actionTitle="Отметить как выходной"
            onAction={() => void apply(chosenDate, true)}
          />
        ) : (
          <View style={styles.holidayList}>
            {inAnchorMonth.map((date) => (
              <View key={date} style={styles.holidayRow}>
                <View style={styles.holidayDot} accessible={false} aria-hidden />
                <Text style={styles.holidayDate}>{formatLongDate(date)}</Text>
                <Button
                  title="Убрать"
                  variant="ghost"
                  onPress={() => void apply(date, false)}
                  disabled={busy}
                />
              </View>
            ))}
          </View>
        )}

        {message !== null ? (
          <Text
            accessibilityRole={message.tone === 'danger' ? 'alert' : undefined}
            accessibilityLiveRegion="polite"
            style={message.tone === 'danger' ? styles.messageDanger : styles.messageSuccess}
          >
            {message.text}
          </Text>
        ) : null}
      </Card>
    </Section>
  );
}

/** Подсказки о дневном лимите — перенесённый текст с экрана календаря (§5, блок 4). */
function LimitHintsSection({ settings }: { settings: ReturnType<typeof useSettings> }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const limit = settings.values.daily_order_limit;
  const enabled = settings.values.daily_order_limit_enabled;

  return (
    <Section title="Что показывает календарь">
      <Card muted>
        <Text style={styles.body}>
          {enabled
            ? `Дневной лимит: ${limit}. Новые заказы можно добавлять при любой загрузке.`
            : 'Дневной лимит выключен. Число заказов показано без категорий и свободных мест. Значение лимита сохраняется и вернётся, когда переключатель снова включат.'}
        </Text>
        <Text style={styles.body}>
          Лимит — это подсказка, а не запрет: даже при «Перегрузе» новый заказ сохраняется.
        </Text>
      </Card>
    </Section>
  );
}

/**
 * Раньше легенда загрузки жила здесь отдельной секцией «Обозначения загрузки
 * в календаре» (`LoadLegendSection`) — «вариант 1» развилки R1 (§8).
 *
 * **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 3, требование B4).** Отдельная секция удалена, а её
 * содержимое перенесено ВНУТРЬ блока «Дневной лимит» — внизу, сразу под
 * переключателем «Показывать лимит в календаре» (см. [`DailyLimitSection`]).
 * «Вариант 2» (компактная легенда под сеткой) сохранён в
 * [`CalendarMonth`](../features/orders/components/CalendarMonth.tsx:1) и
 * включается одним значением `LOAD_LEGEND_ON_CALENDAR`.
 *
 * **ПЕРЕСМОТР (правка №11, EDIT-16 §4.2 + визуальный гейт).** С сетки календаря
 * убрана только подсказка «Под датой…»; компактная легенда возвращена вниз
 * календаря по просьбе заказчика. Развилка R1 (EDIT-7) не переоткрывается:
 * структура «один компонент, две точки показа» сохранена.
 */

/**
 * Кнопка стрелки месяца. ПЕРЕСМОТР (правка №11, EDIT-16 §4.6): стрелки `‹ ›`
 * недели в сетке календаря удалены, поэтому форма кнопки больше не «повторяет»
 * их — это самостоятельный элемент навигации по месяцам в настройках.
 */
function MonthNavButton({
  label,
  glyph,
  onPress,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={hitSlopSize / 4}
      style={({ pressed }) => [styles.monthNavButton, pressed && styles.pressed]}
    >
      <Text style={styles.monthNavGlyph}>{glyph}</Text>
    </Pressable>
  );
}

/** Заголовок раздела с единым отступом и отдельной карточкой содержимого. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.palette.background },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl },
    headerRow: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      marginLeft: -spacing.lg,
      alignItems: 'flex-start',
    },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    subtitle: { marginTop: spacing.xs, fontSize: fontSize.body, color: theme.palette.textMuted },
    section: { marginTop: spacing.xl, gap: spacing.md },
    sectionTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    inlineAction: { marginTop: spacing.lg },
    switchRow: {
      marginTop: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    switchTextBlock: { flexShrink: 1 },
    switchLabel: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    switchHint: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.textMuted },
    body: { fontSize: fontSize.body, lineHeight: 22, color: theme.palette.cocoa700 },
    note: { marginTop: spacing.md, fontSize: fontSize.small, color: theme.palette.textMuted },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    messageSuccess: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      color: theme.palette.success,
    },
    messageDanger: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      color: theme.palette.danger,
    },
    preview: {
      marginTop: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    previewCell: {
      minWidth: hitSlopSize,
      minHeight: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      backgroundColor: theme.palette.surface,
    },
    previewNumber: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    previewCaption: { flexShrink: 1, fontSize: fontSize.small, color: theme.palette.textMuted },
    /**
     * Маркер значимой даты — тот же токен и форма, что в сетке календаря:
     * превью должно показывать ровно то, что кондитер увидит в календаре.
     */
    significantMarker: {
      width: spacing.sm,
      height: spacing.xs,
      borderRadius: radius.pill,
      backgroundColor: theme.palette.significantDate,
    },
    monthBar: {
      marginTop: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    monthNavButton: {
      minWidth: hitSlopSize,
      minHeight: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
      borderRadius: radius.sm,
    },
    monthNavGlyph: { color: theme.palette.cocoa700, fontSize: fontSize.title, fontWeight: '700' },
    monthLabel: {
      flex: 1,
      textAlign: 'center',
      color: theme.palette.cocoa900,
      fontSize: fontSize.small,
      fontWeight: '700',
    },
    pressed: { opacity: 0.7 },
    holidayList: { marginTop: spacing.md, gap: spacing.sm },
    holidayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    holidayDot: {
      width: spacing.md,
      height: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: theme.palette.holidaySoft,
      borderWidth: 1,
      borderColor: theme.palette.holiday,
    },
    holidayDate: { flex: 1, fontSize: fontSize.body, color: theme.palette.cocoa900 },
    /** Легенда внутри блока лимита (B4): отделена от переключателя отступом. */
    legendBlock: { marginTop: spacing.lg, gap: spacing.sm },
    legendRow: { marginTop: spacing.sm },
  });
