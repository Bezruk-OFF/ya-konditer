import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { RepositoryError } from '@/data/repositories/types';
import { useOrdersService, useOrdersStore } from '@/features/orders/CompositionProvider';
import { useSettings } from '@/features/orders/hooks';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, palette, spacing } from '@/ui/theme';

/**
 * Личный кабинет кондитера — мини-этап «Этап 2.5», §5 `plans/STAGE-2-ORDERS.md`.
 *
 * Маршрут `/profile` живёт ВНЕ таб-бара: настройки нужны редко и не должны
 * отнимать место у ежедневных действий. Вход — из шапки «Сегодня».
 *
 * Три раздела:
 *
 * 1. **Настройки приложения** — дневной лимит: числовое поле и переключатель.
 *    Правка идёт через [`settings.set()`](../../src/data/settings.ts:80) внутри
 *    стора ([`setSetting`](../../src/features/orders/store.ts:556)); после записи
 *    обновляется общий снимок, и календарь переоценивается **без перечитывания
 *    заказов** (§4). Флаг `daily_order_limit_enabled` — отдельный ключ: при
 *    выключении значение `daily_order_limit` сохраняется.
 * 2. **Данные кондитера** — форма профиля через `profile.get()`/`profile.save()`.
 *    Черновик живёт в локальном состоянии и **не теряется** при ошибке записи.
 * 3. **Информация о приложении** — версия из `expo-constants`, краткая справка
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

/** Сообщение о результате правки настройки: текст и его смысл. */
interface SettingsMessage {
  text: string;
  tone: 'success' | 'danger';
}

/**
 * Разбирает ввод дневного лимита.
 *
 * Лимит — положительное безопасное целое (`positiveIntegerSchema` в реестре
 * настроек). Принимаем только цифры без знака: «3» — да, «3.5», «-1» и «много»
 * — нет. Возвращаем `null`, чтобы форма показала понятную подсказку, а не
 * отправила мусор в базу.
 */
function parseDailyLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return value;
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

/** Экран кабинета: на web без базы показываем честное «данные недоступны». */
export default function ProfileScreen() {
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

        <SettingsSection settings={settings} api={api} />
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

/** Раздел «Настройки приложения»: дневной лимит (число и переключатель). */
function SettingsSection({
  settings,
  api,
}: {
  settings: ReturnType<typeof useSettings>;
  api: ReturnType<typeof useOrdersStore>;
}) {
  // Черновик поля лимита: `null` — «пользователь ещё не правил», тогда
  // показывается значение из общего снимка настроек. Производное значение
  // вместо синхронизации эффектом: `setState` в теле эффекта ведёт
  // к каскадным рендерам и запрещён правилом `react-hooks/set-state-in-effect`.
  const [editedLimit, setEditedLimit] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [busy, setBusy] = useState(false);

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
      // Сбрасываем черновик: поле снова показывает значение из снимка.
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
    <Section title="Настройки приложения">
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
              trackColor={{ false: palette.borderStrong, true: palette.caramelSoft }}
              thumbColor={enabled ? palette.caramel : palette.surface}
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
        </Card>
      )}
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
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.background,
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
    color: palette.cocoa900,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: fontSize.body,
    color: palette.textMuted,
  },
  section: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  sectionTitle: {
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    color: palette.cocoa900,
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
    color: palette.cocoa900,
  },
  switchHint: {
    marginTop: spacing.xs,
    fontSize: fontSize.small,
    color: palette.textMuted,
  },
  body: {
    fontSize: fontSize.body,
    lineHeight: 22,
    color: palette.cocoa700,
  },
  errorTitle: {
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    color: palette.danger,
  },
  messageSuccess: {
    marginTop: spacing.md,
    fontSize: fontSize.small,
    color: palette.success,
  },
  messageDanger: {
    marginTop: spacing.md,
    fontSize: fontSize.small,
    color: palette.danger,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  infoLabel: {
    fontSize: fontSize.body,
    color: palette.textMuted,
    flexShrink: 1,
  },
  infoValue: {
    fontSize: fontSize.body,
    fontWeight: '600',
    color: palette.cocoa900,
  },
  disclaimer: {
    marginTop: spacing.md,
  },
  disclaimerTitle: {
    fontSize: fontSize.body,
    fontWeight: '600',
    color: palette.warning,
    marginBottom: spacing.sm,
  },
  helpText: {
    fontSize: fontSize.body,
    lineHeight: 22,
    color: palette.cocoa700,
  },
});
