import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { RepositoryError } from '@/data/repositories/types';
import type { TaxMode } from '@/data/schema';
import { formatKopecks } from '@/domain/money';
import { THEME_MODES, THEME_SCHEMES } from '@/domain/theme';
import type { ThemeMode, ThemeScheme } from '@/domain/theme';
import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';
import {
  useOrderReminders,
  useSettings,
  useSetTheme,
  useThemeSettings,
} from '@/features/orders/hooks';
import {
  parseLaborRateToKopecks,
  parsePercentInput,
  parsePrepaymentAmountInput,
  parseWholePercentInput,
  validationMessage,
} from '@/features/orders/profileSettings';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Личный кабинет кондитера — мини-этап «Этап 2.5», §5 `plans/STAGE-2-ORDERS.md`.
 *
 * Маршрут `/profile` живёт ВНЕ таб-бара: настройки нужны редко и не должны
 * отнимать место у ежедневных действий. Вход — из шапки «Сегодня».
 *
 * Пять разделов:
 *
 * 1. **Настройки приложения** — дневной лимит: числовое поле и переключатель.
 *    Правка идёт через [`settings.set()`](../../src/data/settings.ts:80) внутри
 *    стора ([`setSetting`](../../src/features/orders/store.ts:556)); после записи
 *    обновляется общий снимок, и календарь переоценивается **без перечитывания
 *    заказов** (§4). Флаг `daily_order_limit_enabled` — отдельный ключ: при
 *    выключении значение `daily_order_limit` сохраняется.
 * 2. **Налог (НПД)** — режим `tax_mode`, ставки с физлиц и юрлиц, вычет налога
 *    в чистой прибыли (пункт 2 мини-правки 5-2, §3.2 `plans/STAGE-5-FIXES.md`).
 *    Режим и переключатель применяются сразу, ставки — по кнопке; невалидная
 *    ставка отклоняется схемой `percentSchema`, а её сообщение показывается
 *    рядом с полем.
 * 3. **Себестоимость** — ставка трудозатрат `labor_rate_per_hour` (пункт 5,
 *    фаза 5-2): ввод в рублях через
 *    [`parseAmountToKopecks()`](../../src/domain/money.ts:62), хранение целыми
 *    копейками/час, показ через [`formatKopecks()`](../../src/domain/money.ts:85).
 *    Ставка влияет только на новые расчёты: снимки прошлых заказов неприкосновенны.
 * 4. **Данные кондитера** — форма профиля через `profile.get()`/`profile.save()`.
 *    Черновик живёт в локальном состоянии и **не теряется** при ошибке записи.
 * 5. **Информация о приложении** — версия из `expo-constants`, краткая справка
 *    и дисклеймер о налоговом расчёте.
 *
 * Деньги, баланс заказа и статусы здесь не считаются: это слои соседних
 * подзадач. Экран только пишет настройку и профиль.
 *
 * На web без доступного SQLite показываем «Данные недоступны в этом режиме»
 * и не монтируем форму: никаких записей, которые невозможно сохранить (§5).
 */

/** Версия приложения из Expo-конфигурации. `null` на раннем старте или в тестах. */
const APP_VERSION = Constants.expoConfig?.version ?? null;

/** Название приложения — совпадает с `app.json`. */
const APP_NAME = 'Я кондитер';

/** Форма профиля в виде строк: пустое значение — пустая строка, не `null`. */
interface ProfileDraft {
  name: string;
  phone: string;
  additionalContact: string;
  note: string;
}

const EMPTY_DRAFT: ProfileDraft = { name: '', phone: '', additionalContact: '', note: '' };

/**
 * Подписи режимов темы (правка №3, EDIT-8 §4.4). Живут рядом с разделами
 * профиля: текст для человека, а не идентификатор настройки.
 */
const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Как в системе',
};

/**
 * Подписи десяти светлых схем (правка №3, EDIT-8 §4.4). Порядок совпадает с
 * [`THEME_SCHEMES`](../../domain/theme.ts:1), поэтому сетка чипов читается как
 * «от родного какао к прохладной лаванде».
 */
const THEME_SCHEME_LABELS: Record<ThemeScheme, string> = {
  cocoa: 'Какао',
  caramel: 'Карамель',
  honey: 'Мёд',
  vanilla: 'Ваниль',
  mint: 'Мята',
  pistachio: 'Фисташка',
  berry: 'Ягода',
  cherry: 'Вишня',
  lavender: 'Лаванда',
  coffee: 'Кофе',
};

/** Сообщение о результате правки настройки: текст и его смысл. */
interface SettingsMessage {
  text: string;
  tone: 'success' | 'danger';
}

/*
 * ПЕРЕСМОТР (правка №2 EDIT-7, §5 блок 1). Разбор ввода дневного лимита
 * `parseDailyLimit()` и сам блок лимита переехали в «Настройки календаря»
 * [`calendar-settings.tsx`](calendar-settings.tsx:1). Правило не изменилось
 * и не удалено: положительное безопасное целое, только цифры без знака.
 * Вторая копия правила здесь не заводится (§8 п. 8: «перенос без второго
 * источника правды»).
 */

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

/** Экран кабинета: на web без базы показываем честное «данные недоступны». */
export default function ProfileScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Профиль
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Настройки и профиль хранятся в локальной базе на Android: Expo Go, эмулятор или установленная сборка. Web — режим предпросмотра вёрстки."
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <ProfileContent />;
}

/** Содержимое кабинета; монтируется только при доступной базе. */
function ProfileContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const service = useOrdersService();
  const api = useOrdersStore();
  const settings = useSettings();

  const [helpOpen, setHelpOpen] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Button title="Назад" variant="ghost" onPress={goBack} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          Профиль
        </Text>
        <Text style={styles.subtitle}>Настройки мастерской и данные о вас</Text>

        {/*
          ПЕРЕСМОТР (правка №2 EDIT-7, §5 блок 1): блок «Настройки приложения»
          (дневной лимит) удалён из профиля и перенесён на экран
          [`calendar-settings`](calendar-settings.tsx:1). Сам раздел не
          потерян — он живёт на новом экране вместе с остальными настройками
          календаря.
        */}
        <RemindersSection />
        <FinanceSettingsSection settings={settings} api={api} />
        {/*
          Раздел «Оформление» (правка №3, EDIT-8 §4.4): режим темы и светлая схема.
          Презентационный: чтение — `useThemeSettings()`, запись — `useSetTheme()`,
          перекраска применяется сразу (§4.4).
        */}
        <ThemeSection />
        <TaxSettingsSection settings={settings} api={api} />
        <CostingSettingsSection settings={settings} api={api} />
        <ProfileSection service={service} />
        <ReferenceSection />
        <InfoSection onOpenHelp={() => setHelpOpen(true)} />

        <Sheet
          visible={helpOpen}
          title="Как устроено приложение"
          onClose={() => setHelpOpen(false)}
        >
          <Text style={styles.helpText}>
            «{APP_NAME}» помогает вести заказы на домашние торты: сроки выдачи, оплаты и остатки по
            долгам. Все данные хранятся только на вашем устройстве и не отправляются в интернет.
          </Text>
          <Text style={styles.helpText}>
            Дневной лимит — это подсказка о загрузке, а не запрет. Даже при «Перегрузе» новый заказ
            сохраняется.
          </Text>
          <Text style={styles.helpText}>
            Налоговый расчёт в будущих версиях носит информационный характер: приложение не заменяет
            консультацию с налоговым специалистом и не подаёт отчётность.
          </Text>
        </Sheet>
      </ScrollView>
    </SafeAreaView>
  );
}

/*
 * ПЕРЕСМОТР (правка №2 EDIT-7, §5 блок 1). Раздел «Настройки приложения»
 * (`SettingsSection`) с дневным лимитом УДАЛЁН из профиля и целиком перенесён
 * на экран [`calendar-settings`](calendar-settings.tsx:1) — туда же, где живут
 * значимые даты и выходные дни. Записи через `api.setSetting('daily_order_limit')`
 * и `'daily_order_limit_enabled'` и реестр настроек не изменились: второго
 * источника правды не появилось, поведение переехало без потерь.
 */

/**
 * Раздел «Напоминания»: **разрешение ОС** на уведомления (правка №6).
 *
 * Глобального переключателя `order_reminders_enabled` больше нет — напоминание
 * настраивается в каждом заказе (флаг + число дней до срока). Здесь остаётся
 * только запрос системного разрешения: `requestPermission()` и запись флага
 * `order_reminders_prompted`. Состояние разрешения читается текстом, а не
 * только цветом (§9.4).
 */
function RemindersSection() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const reminders = useOrderReminders();
  const [message, setMessage] = useState<SettingsMessage | null>(null);

  const requestPermission = async () => {
    if (reminders.busy) return;
    setMessage(null);
    try {
      const granted = await reminders.requestPermission();
      setMessage({
        text: granted
          ? 'Разрешение на уведомления выдано. Напоминания о сроках придут.'
          : 'Разрешение не выдано. Уведомления можно включить в настройках системы.',
        tone: granted ? 'success' : 'danger',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось запросить разрешение. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    }
  };

  const permissionHint =
    reminders.permissionGranted === false
      ? 'Разрешение на уведомления не выдано. Его можно включить в настройках системы.'
      : 'Напоминания настраиваются в каждом заказе; здесь — разрешение на уведомления. Уведомления работают без интернета.';

  return (
    <Section title="Напоминания">
      <Card>
        <Text style={styles.switchLabel}>Разрешение на уведомления</Text>
        <Text style={styles.switchHint}>{permissionHint}</Text>

        <Button
          title="Разрешить уведомления"
          variant="secondary"
          onPress={() => void requestPermission()}
          loading={reminders.busy}
          fullWidth
          style={styles.inlineAction}
        />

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

/**
 * Раздел «Финансы»: база выручки и порог предоплаты.
 *
 * Оба ключа меняют представления немедленно: `revenue_basis` — базу выручки в
 * разделе «Финансы» (§10.4), `prepayment_threshold` — подсказку предоплаты в
 * мастере заказа. Правка идёт через [`setSetting()`](../../src/features/orders/store.ts:553),
 * поэтому снимок настроек обновляется без перечитывания заказов. Схема и
 * миграции не меняются (§3.5 `plans/STAGE-5-FIXES.md`).
 */
function FinanceSettingsSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState<string | null>(null);
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [busy, setBusy] = useState(false);

  const basis = settings.values.revenue_basis;
  const mode = settings.values.prepayment_threshold_mode;
  const isAmountMode = mode === 'amount';
  // Производное значение вместо синхронизации эффектом: `null` — «не правил»,
  // а поле показывает сохранённое значение активного режима.
  const savedValue = isAmountMode
    ? formatKopecks(settings.values.prepayment_threshold_amount, { withSymbol: false })
    : String(settings.values.prepayment_threshold);
  const thresholdDraft = draft ?? savedValue;

  const changeBasis = async (next: typeof basis) => {
    if (busy || next === basis) return;
    setBusy(true);
    try {
      await api.setSetting('revenue_basis', next);
      setMessage({
        text:
          next === 'due_date'
            ? 'Выручка считается по сроку заказа.'
            : 'Выручка считается по дате оплаты.',
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось изменить базу выручки. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const changeMode = async (next: typeof mode) => {
    if (busy || next === mode) return;
    setBusy(true);
    try {
      await api.setSetting('prepayment_threshold_mode', next);
      // Смена режима сбрасывает черновик: форма показывает сохранённое
      // значение нового режима, а не ввод прежнего.
      setDraft(null);
      setThresholdError(null);
      setMessage({
        text:
          next === 'amount'
            ? 'Порог предоплаты задаётся фиксированной суммой.'
            : 'Порог предоплаты задаётся процентом от суммы заказа.',
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось изменить режим порога. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const saveThreshold = async () => {
    if (busy) return;

    if (isAmountMode) {
      const parsed = parsePrepaymentAmountInput(thresholdDraft);
      if (parsed === null) {
        setThresholdError('Введите сумму в рублях — например, 2 000.');
        setMessage(null);
        return;
      }
      setThresholdError(null);
      setBusy(true);
      try {
        await api.setSetting('prepayment_threshold_amount', parsed);
        setDraft(null);
        setMessage({
          text:
            parsed === 0
              ? 'Порог предоплаты отключён: мастер не будет подсказывать сумму.'
              : `Порог предоплаты сохранён: ${formatKopecks(parsed)}.`,
          tone: 'success',
        });
      } catch (caught) {
        setMessage({
          text:
            validationMessage(caught) ??
            writeErrorMessage(
              caught,
              'Не удалось сохранить порог. Ввод сохранён — попробуйте ещё раз.',
            ),
          tone: 'danger',
        });
      } finally {
        setBusy(false);
      }
      return;
    }

    const parsed = parseWholePercentInput(thresholdDraft);
    if (parsed === null) {
      setThresholdError('Введите целое число от 0 до 100 — например, 50.');
      setMessage(null);
      return;
    }
    setThresholdError(null);
    setBusy(true);
    try {
      await api.setSetting('prepayment_threshold', parsed);
      setDraft(null);
      setMessage({
        text:
          parsed === 0
            ? 'Порог предоплаты отключён: мастер не будет подсказывать сумму.'
            : `Порог предоплаты сохранён: ${parsed} % от суммы заказа.`,
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text:
          validationMessage(caught) ??
          writeErrorMessage(
            caught,
            'Не удалось сохранить порог. Ввод сохранён — попробуйте ещё раз.',
          ),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Финансы">
      <SettingsLoader settings={settings}>
        <Card>
          <Text style={styles.groupLabel}>Считать выручку</Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="База выручки"
            style={styles.chips}
          >
            <Chip
              label="По сроку"
              selected={basis === 'due_date'}
              accessibilityHint="Выручка попадает в период по дате срока заказа"
              onPress={() => void changeBasis('due_date')}
            />
            <Chip
              label="По дате оплаты"
              selected={basis === 'payment_date'}
              accessibilityHint="Выручка попадает в период по дате фактической оплаты"
              onPress={() => void changeBasis('payment_date')}
            />
          </View>
          <Text style={styles.sectionHint}>
            Выбор сразу меняет базу выручки в разделе «Финансы»: «По сроку» связывает выручку с
            датой выдачи заказа, «По дате оплаты» — с днём, когда пришли деньги.
          </Text>

          <Text style={styles.groupLabel}>Порог предоплаты</Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Единица измерения порога предоплаты"
            style={styles.chips}
          >
            <Chip
              label="Процент"
              selected={mode === 'percent'}
              accessibilityHint="Порог задаётся процентом от суммы заказа"
              onPress={() => void changeMode('percent')}
            />
            <Chip
              label="Сумма, ₽"
              selected={mode === 'amount'}
              accessibilityHint="Порог задаётся фиксированной суммой"
              onPress={() => void changeMode('amount')}
            />
          </View>

          <Field
            label={isAmountMode ? 'Порог предоплаты, ₽' : 'Порог предоплаты, %'}
            value={thresholdDraft}
            onChangeText={(text) => {
              setDraft(text);
              if (thresholdError !== null) setThresholdError(null);
            }}
            keyboardType={isAmountMode ? 'decimal-pad' : 'number-pad'}
            error={thresholdError ?? undefined}
            hint={
              isAmountMode
                ? 'Фиксированная предоплата, ₽; 0 — не подсказывать. Мастер предложит эту сумму.'
                : 'Порог предоплаты, % от суммы заказа; 0 — не подсказывать. Мастер предложит внести эту долю.'
            }
            disabled={busy}
            placeholder={isAmountMode ? 'Например, 2 000' : 'Например, 50'}
          />

          <Button
            title="Сохранить порог"
            onPress={() => void saveThreshold()}
            loading={busy}
            fullWidth
            style={styles.inlineAction}
          />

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
      </SettingsLoader>
    </Section>
  );
}

/**
 * Раздел «Оформление» (правка №3, EDIT-8 §4.4): выбор режима темы и светлой схемы.
 *
 * Презентационный компонент: читает **сырые** значения настроек через
 * [`useThemeSettings()`](../../features/orders/hooks.ts:344), а пишет через
 * [`useSetTheme()`](../../features/orders/hooks.ts:361). Ошибка записи показывается
 * текстом и **не сбрасывает** выбор: значение чипа производно от снимка настроек,
 * а снимок при неудаче не меняется (§4.4).
 *
 * Динамические цвета приходят из [`useTheme()`](../../ui/ThemeProvider.tsx:109) —
 * прямой статический `palette` здесь не используется.
 */
function ThemeSection() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §4.4, §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { mode, scheme } = useThemeSettings();
  const { setMode, setScheme } = useSetTheme();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<SettingsMessage | null>(null);

  const chooseMode = async (next: ThemeMode) => {
    if (busy || next === mode) return;
    setBusy(true);
    try {
      await setMode(next);
      setMessage({
        text: `Режим темы: ${THEME_MODE_LABELS[next].toLowerCase()}.`,
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось изменить режим темы. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const chooseScheme = async (next: ThemeScheme) => {
    if (busy || next === scheme) return;
    setBusy(true);
    try {
      await setScheme(next);
      setMessage({ text: `Схема «${THEME_SCHEME_LABELS[next]}» выбрана.`, tone: 'success' });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось выбрать схему. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Оформление">
      <Card>
        <Text style={styles.groupLabel}>Режим темы</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Режим темы" style={styles.chips}>
          {THEME_MODES.map((value) => (
            <Chip
              key={value}
              label={THEME_MODE_LABELS[value]}
              selected={mode === value}
              accessibilityHint={`Режим темы: ${THEME_MODE_LABELS[value]}`}
              onPress={() => void chooseMode(value)}
            />
          ))}
        </View>
        <Text style={styles.sectionHint}>
          «Как в системе» следует теме телефона: смена дня на ночь перекрасит приложение без
          перезапуска.
        </Text>

        <Text style={styles.groupLabel}>Светлая схема</Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Светлая схема оформления"
          style={styles.chips}
        >
          {THEME_SCHEMES.map((value) => (
            <Chip
              key={value}
              label={THEME_SCHEME_LABELS[value]}
              selected={scheme === value}
              accessibilityHint={`Светлая схема: ${THEME_SCHEME_LABELS[value]}`}
              onPress={() => void chooseScheme(value)}
            />
          ))}
        </View>
        <Text style={styles.sectionHint}>
          {theme.scheme === 'dark'
            ? 'Схема применится, когда включите светлую тему: в тёмной схемы не различаются.'
            : 'Схема применяется сразу: меняются кнопки, ссылки и акценты.'}
        </Text>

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

/** Общая обёртка настроек: ошибка чтения, загрузка или содержимое секции. */
function SettingsLoader({
  settings,
  children,
}: {
  settings: ReturnType<typeof useSettings>;
  children: ReactNode;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (settings.isError) {
    return (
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
    );
  }

  if (!settings.loaded) {
    return (
      <Card muted>
        <Text style={styles.body}>Загружаем настройки…</Text>
      </Card>
    );
  }

  return <>{children}</>;
}

/**
 * Раздел «Налог (НПД)»: режим, ставки и учёт налога в чистой прибыли.
 *
 * Режим и переключатель применяются сразу (как флаг дневного лимита), ставки —
 * по кнопке: их удобно ввести обе и сохранить одним действием. Невалидная ставка
 * отклоняется `percentSchema`, а не «сохраняется на глазок»: сообщение берём из
 * причины Zod, чтобы подсказка говорила, что именно не так.
 */
function TaxSettingsSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета Switch — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [editedIndividual, setEditedIndividual] = useState<string | null>(null);
  const [editedLegal, setEditedLegal] = useState<string | null>(null);
  const [individualError, setIndividualError] = useState<string | null>(null);
  const [legalError, setLegalError] = useState<string | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [busy, setBusy] = useState(false);

  const mode = settings.values.tax_mode;
  const inNetProfit = settings.values.tax_in_net_profit;
  // Производное значение вместо синхронизации эффектом: `null` — «не правил».
  const individualDraft = editedIndividual ?? String(settings.values.tax_rate_individual);
  const legalDraft = editedLegal ?? String(settings.values.tax_rate_legal);

  const ratesHint =
    mode === 'npd'
      ? undefined
      : 'Включите режим НПД, чтобы налог считался. Ставка сохранится и без включения.';

  const changeMode = async (next: TaxMode) => {
    if (busy || next === mode) return;
    setBusy(true);
    try {
      await api.setSetting('tax_mode', next);
      setMessage({
        text:
          next === 'npd'
            ? 'Режим НПД включён: налог считается в «Финансах».'
            : 'Режим НПД выключен: налог не начисляется, ставки сохранены.',
        tone: 'success',
      });
    } catch (caught) {
      setMessage({
        text: writeErrorMessage(caught, 'Не удалось изменить режим налога. Попробуйте ещё раз.'),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const saveRates = async () => {
    if (busy) return;

    const individual = parsePercentInput(individualDraft);
    const legal = parsePercentInput(legalDraft);

    setIndividualError(individual === null ? 'Введите ставку числом — например, 4 или 4,5.' : null);
    setLegalError(legal === null ? 'Введите ставку числом — например, 6 или 6,5.' : null);

    if (individual === null || legal === null) {
      setMessage(null);
      return;
    }

    setBusy(true);
    try {
      await api.setSetting('tax_rate_individual', individual);
      // Черновик сбрасываем только после успеха: при ошибке ввод не теряется.
      setEditedIndividual(null);
      await api.setSetting('tax_rate_legal', legal);
      setEditedLegal(null);
      setMessage({ text: 'Ставки налога сохранены.', tone: 'success' });
    } catch (caught) {
      setMessage({
        text:
          validationMessage(caught) ??
          writeErrorMessage(
            caught,
            'Не удалось сохранить ставки. Ввод сохранён — попробуйте ещё раз.',
          ),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleInNetProfit = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.setSetting('tax_in_net_profit', next);
      setMessage({
        text: next
          ? 'Налог вычитается в чистой прибыли.'
          : 'Налог показан справочно и не вычитается из чистой прибыли.',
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
    <Section title="Налог (НПД)">
      <SettingsLoader settings={settings}>
        <Card>
          <Text style={styles.groupLabel}>Режим налогообложения</Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Режим налогообложения"
            style={styles.chips}
          >
            <Chip
              label="Выключено"
              selected={mode === 'none'}
              accessibilityHint="Налог не считается, ставки сохраняются"
              onPress={() => void changeMode('none')}
            />
            <Chip
              label="НПД"
              selected={mode === 'npd'}
              accessibilityHint="Налог на профессиональный доход: считается в «Финансах»"
              onPress={() => void changeMode('npd')}
            />
          </View>

          <View style={styles.stackedFields}>
            <Field
              label="Ставка с физлиц, %"
              value={individualDraft}
              onChangeText={(text) => {
                setEditedIndividual(text);
                if (individualError !== null) setIndividualError(null);
              }}
              keyboardType="decimal-pad"
              error={individualError ?? undefined}
              hint={ratesHint ?? 'НПД с доходов от физических лиц.'}
              disabled={busy}
              placeholder="Например, 4"
            />
            <Field
              label="Ставка с юрлиц и ИП, %"
              value={legalDraft}
              onChangeText={(text) => {
                setEditedLegal(text);
                if (legalError !== null) setLegalError(null);
              }}
              keyboardType="decimal-pad"
              error={legalError ?? undefined}
              hint={
                ratesHint ?? 'НПД с доходов от юридических лиц и индивидуальных предпринимателей.'
              }
              disabled={busy}
              placeholder="Например, 6"
            />
          </View>

          <Button
            title="Сохранить ставки"
            onPress={() => void saveRates()}
            loading={busy}
            fullWidth
            style={styles.inlineAction}
          />

          <View style={styles.switchRow}>
            <View style={styles.switchTextBlock}>
              <Text style={styles.switchLabel}>Вычитать налог в чистой прибыли</Text>
              <Text style={styles.switchHint}>
                {inNetProfit
                  ? 'Включено: налог уменьшает чистую прибыль в «Финансах».'
                  : 'Выключено: налог показан справочно, но из прибыли не вычитается.'}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Вычитать налог в чистой прибыли"
              accessibilityHint="Влияет на расчёт чистой прибыли в разделе «Финансы»"
              accessibilityRole="switch"
              accessibilityState={{ checked: inNetProfit, busy }}
              disabled={busy}
              value={inNetProfit}
              onValueChange={(next) => void toggleInNetProfit(next)}
              trackColor={{ false: theme.palette.borderStrong, true: theme.palette.caramelSoft }}
              thumbColor={inNetProfit ? theme.palette.caramel : theme.palette.surface}
            />
          </View>

          <Text style={styles.sectionHint}>
            Изменение ставок пересчитывает налог и чистую прибыль в «Финансах». Это ваши ставки:
            ошибка в них ведёт к неверному платежу в ФНС — сверяйте суммы в приложении «Мой налог».
          </Text>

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
      </SettingsLoader>
    </Section>
  );
}

/**
 * Раздел «Себестоимость»: ставка трудозатрат в час.
 *
 * Значение хранится целым числом копеек/час. Ввод — в рублях, потому что
 * кондитер думает рублями; разбор делает [`parseAmountToKopecks()`](../../src/domain/money.ts:62).
 * Ставка влияет только на новые расчёты: снимки себестоимости прошлых заказов
 * (`orders.cost_snapshot`, `order_items.unit_cost`) не пересчитываются.
 */
function CostingSettingsSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [editedLabor, setEditedLabor] = useState<string | null>(null);
  const [laborError, setLaborError] = useState<string | null>(null);
  const [editedMargin, setEditedMargin] = useState<string | null>(null);
  const [marginError, setMarginError] = useState<string | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [busy, setBusy] = useState(false);

  const labor = settings.values.labor_rate_per_hour;
  const laborDraft = editedLabor ?? formatKopecks(labor, { withSymbol: false });
  const targetMargin = settings.values.target_margin_percent;
  const marginDraft = editedMargin ?? String(targetMargin);

  const saveLabor = async () => {
    if (busy) return;

    const parsed = parseLaborRateToKopecks(laborDraft);
    if (parsed === null) {
      setLaborError('Введите сумму в рублях — например, 350 или 350,50.');
      setMessage(null);
      return;
    }

    setLaborError(null);
    setBusy(true);
    try {
      await api.setSetting('labor_rate_per_hour', parsed);
      setEditedLabor(null);
      setMessage({ text: `Ставка сохранена: ${formatKopecks(parsed)} в час.`, tone: 'success' });
    } catch (caught) {
      setMessage({
        text:
          validationMessage(caught) ??
          writeErrorMessage(
            caught,
            'Не удалось сохранить ставку. Ввод сохранён — попробуйте ещё раз.',
          ),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Сохраняет целевую маржу (целые проценты 0..99).
   *
   * Верхнюю границу 99 проверяет схема реестра настроек: при 100 %
   * рекомендуемая цена уходит в бесконечность. Здесь отклоняем только
   * нечисловой и выходящий за общий диапазон ввод, чтобы поле подсветилось.
   */
  const saveMargin = async () => {
    if (busy) return;

    const parsed = parseWholePercentInput(marginDraft);
    if (parsed === null || parsed > 99) {
      setMarginError('Введите целое число от 0 до 99 — например, 30.');
      setMessage(null);
      return;
    }

    setMarginError(null);
    setBusy(true);
    try {
      await api.setSetting('target_margin_percent', parsed);
      setEditedMargin(null);
      setMessage({ text: `Целевая маржа сохранена: ${parsed} %.`, tone: 'success' });
    } catch (caught) {
      setMessage({
        text:
          validationMessage(caught) ??
          writeErrorMessage(
            caught,
            'Не удалось сохранить маржу. Ввод сохранён — попробуйте ещё раз.',
          ),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Себестоимость">
      <SettingsLoader settings={settings}>
        <Card>
          <Field
            label="Ставка трудозатрат, ₽/час"
            value={laborDraft}
            onChangeText={(text) => {
              setEditedLabor(text);
              if (laborError !== null) setLaborError(null);
            }}
            keyboardType="decimal-pad"
            error={laborError ?? undefined}
            hint={`Сколько стоит ваш час работы. Сейчас: ${formatKopecks(labor)} в час.`}
            disabled={busy}
            placeholder="Например, 350"
          />

          <Button
            title="Сохранить ставку"
            onPress={() => void saveLabor()}
            loading={busy}
            fullWidth
            style={styles.inlineAction}
          />

          <Field
            label="Целевая маржа, %"
            value={marginDraft}
            onChangeText={(text) => {
              setEditedMargin(text);
              if (marginError !== null) setMarginError(null);
            }}
            keyboardType="number-pad"
            error={marginError ?? undefined}
            hint="Используется для рекомендуемой цены в рецепте. Сейчас: маржа подсказывает цену с этой наценкой."
            disabled={busy}
            placeholder="Например, 30"
          />

          <Button
            title="Сохранить маржу"
            onPress={() => void saveMargin()}
            loading={busy}
            fullWidth
            style={styles.inlineAction}
          />

          <Text style={styles.sectionHint}>
            Ставка и целевая маржа влияют на новые расчёты. Прошлые заказы хранят свои суммы и не
            пересчитываются.
          </Text>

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
      </SettingsLoader>
    </Section>
  );
}

/**
 * Раздел «Справочники»: вход в справочник ингредиентов.
 *
 * Ингредиенты — не таб: их правят редко, вход нужен рядом с настройками
 * мастерской. Каталог изделий открывается из шапки «Сегодня», а ингредиенты —
 * отсюда и из каталога (§7.2). Новый таб не добавляется — вкладок по-прежнему
 * пять (§8 плана).
 */
function ReferenceSection() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Section title="Справочники">
      <Card>
        <Text style={styles.body}>
          Ингредиенты хранят цену и фасовку. По ним считается себестоимость рецептов изделий.
        </Text>
        <Button
          title="Ингредиенты"
          variant="secondary"
          onPress={() => router.push('/ingredients')}
          fullWidth
          style={styles.inlineAction}
        />
        <Button
          title="Каталог изделий"
          variant="ghost"
          onPress={() => router.push('/catalog')}
          fullWidth
          style={styles.inlineAction}
        />
      </Card>
    </Section>
  );
}

/** Раздел «Данные кондитера»: форма профиля с сохранением черновика. */
function ProfileSection({ service }: { service: ReturnType<typeof useOrdersService> }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState<ProfileDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  // Чтение профиля: `setState` вызывается только в асинхронных колбэках,
  // а не синхронно в теле эффекта — иначе React ругается на каскадные рендеры.
  useEffect(() => {
    let active = true;
    service.profile
      .get()
      .then((profile) => {
        if (!active) return;
        // Пустая форма — нормальный старт: профиль необязателен.
        setDraft({
          name: profile.name ?? '',
          phone: profile.phone ?? '',
          additionalContact: profile.additionalContact ?? '',
          note: profile.note ?? '',
        });
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError('Не удалось прочитать данные профиля. Проверьте устройство и повторите.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [service, reloadToken]);

  /** Повтор чтения: сбрасываем состояние и запускаем эффект заново. */
  const retryLoad = () => {
    setLoading(true);
    setLoadError(null);
    setReloadToken((token) => token + 1);
  };

  const update = (field: keyof ProfileDraft, value: string) => {
    // Черновик обновляется локально и не теряется при ошибке записи.
    setDraft((prev) => ({ ...prev, [field]: value }));
    if (saveError !== null) setSaveError(null);
    if (saved) setSaved(false);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await service.profile.save({
        name: draft.name,
        phone: draft.phone,
        additionalContact: draft.additionalContact,
        note: draft.note,
      });
      setSaved(true);
    } catch (caught) {
      // Ввод остаётся в локальном состоянии — кондитер не набирает заново.
      setSaveError(
        writeErrorMessage(
          caught,
          'Не удалось сохранить профиль. Ввод сохранён — попробуйте ещё раз.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Данные кондитера">
      {loading ? (
        <Card muted>
          <Text style={styles.body}>Загружаем данные профиля…</Text>
        </Card>
      ) : loadError !== null ? (
        <Card muted>
          <Text accessibilityRole="alert" style={styles.errorTitle}>
            Не удалось загрузить профиль
          </Text>
          <Text style={styles.body}>{loadError}</Text>
          <Button
            title="Повторить загрузку"
            variant="secondary"
            onPress={retryLoad}
            style={styles.inlineAction}
          />
        </Card>
      ) : (
        <Card>
          <View style={styles.fields}>
            <Field
              label="Имя или название мастерской"
              value={draft.name}
              onChangeText={(text) => update('name', text)}
              placeholder="Например, Анна или «Малина»"
              hint="Появится в документах и напоминаниях."
            />
            <Field
              label="Телефон"
              value={draft.phone}
              onChangeText={(text) => update('phone', text)}
              keyboardType="phone-pad"
              placeholder="+7 900 000-00-00"
              hint="Основной номер для связи с вами."
            />
            <Field
              label="Дополнительный контакт"
              value={draft.additionalContact}
              onChangeText={(text) => update('additionalContact', text)}
              placeholder="Мессенджер, ссылка или почта"
              hint="Необязательно: где вас ещё можно найти."
            />
            <Field
              label="Заметка"
              value={draft.note}
              onChangeText={(text) => update('note', text)}
              multiline
              placeholder="Что важно помнить о вас или мастерской"
              hint="Необязательно: свободная заметка для себя."
            />
          </View>

          <Button
            title="Сохранить профиль"
            onPress={() => void save()}
            loading={saving}
            fullWidth
            style={styles.inlineAction}
          />

          {saveError !== null ? (
            <Text accessibilityRole="alert" style={styles.messageDanger}>
              {saveError}
            </Text>
          ) : saved ? (
            <Text accessibilityLiveRegion="polite" style={styles.messageSuccess}>
              Профиль сохранён.
            </Text>
          ) : null}
        </Card>
      )}
    </Section>
  );
}

/** Раздел «Информация о приложении»: версия, справка и дисклеймер. */
function InfoSection({ onOpenHelp }: { onOpenHelp: () => void }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Section title="Информация о приложении">
      <Card>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Приложение</Text>
          <Text style={styles.infoValue}>{APP_NAME}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Версия</Text>
          <Text style={styles.infoValue}>{APP_VERSION ?? 'не определена'}</Text>
        </View>
        <Button
          title="Справка"
          variant="secondary"
          onPress={onOpenHelp}
          fullWidth
          style={styles.inlineAction}
        />
      </Card>

      <Card muted style={styles.disclaimer}>
        <Text style={styles.disclaimerTitle}>Важно о налоговом расчёте</Text>
        <Text style={styles.body}>
          Расчёт налогов и прибыли носит информационный характер. Приложение не подаёт отчётность и
          не заменяет консультацию со специалистом.
        </Text>
      </Card>
    </Section>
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
    safeArea: {
      flex: 1,
      backgroundColor: theme.palette.background,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
    },
    headerRow: {
      minHeight: hitSlopSize,
      justifyContent: 'center',
      marginLeft: -spacing.lg,
      alignItems: 'flex-start',
    },
    title: {
      fontSize: fontSize.display,
      fontWeight: '700',
      color: theme.palette.cocoa900,
    },
    subtitle: {
      marginTop: spacing.xs,
      fontSize: fontSize.body,
      color: theme.palette.textMuted,
    },
    section: {
      marginTop: spacing.xl,
      gap: spacing.md,
    },
    sectionTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    fields: {
      gap: spacing.lg,
    },
    inlineAction: {
      marginTop: spacing.lg,
    },
    switchRow: {
      marginTop: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    switchTextBlock: {
      flexShrink: 1,
    },
    switchLabel: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    switchHint: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    groupLabel: {
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    stackedFields: {
      marginTop: spacing.lg,
      gap: spacing.lg,
    },
    sectionHint: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      lineHeight: 20,
      color: theme.palette.textMuted,
    },
    body: {
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
    errorTitle: {
      fontSize: fontSize.subtitle,
      fontWeight: '600',
      color: theme.palette.danger,
    },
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
    infoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginTop: spacing.sm,
    },
    infoLabel: {
      fontSize: fontSize.body,
      color: theme.palette.textMuted,
      flexShrink: 1,
    },
    infoValue: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
    },
    disclaimer: {
      marginTop: spacing.md,
    },
    disclaimerTitle: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.warning,
      marginBottom: spacing.sm,
    },
    helpText: {
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
  });
