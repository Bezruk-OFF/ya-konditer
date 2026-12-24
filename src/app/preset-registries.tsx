import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import {
  normalizePresetText,
  type PresetRenameResult,
  type PresetSuggestion,
} from '@/data/repositories/presets';
import { PresetRow } from '@/features/clients/components/PresetRow';
import { usePresetMutations, usePresetRows } from '@/features/clients/hooks';
import type { PresetKind } from '@/features/clients/keys';
import {
  presetCreateLabel,
  presetCreatePlaceholder,
  presetEmptyDescription,
  presetEmptyTitle,
  presetKindDescription,
  presetKindShortLabel,
  presetKindTitle,
  presetReadError,
  presetUsageLabel,
  presetWriteError,
} from '@/features/clients/presetMessages';
import { useOrdersStore } from '@/features/orders/CompositionProvider';
import { useSetting } from '@/features/orders/hooks';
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
 * Экран управления реестрами подсказок (правка №6 EDIT-11, §7.1).
 *
 * Живёт вне таб-бара, сосед `/profile` и `/calendar-settings`: реестры правят
 * редко. Один экран управляет **двумя** реестрами — «Поводы заказа»
 * (`reason`) и «Названия дат» (`date-title`) — переключателем-чипом:
 * обе секции работают с одним компонентом строки [`PresetRow`](../features/clients/components/PresetRow.tsx:…)
 * и одинаковыми операциями.
 *
 * Операции собираются здесь, а правила живут в слое данных (§2 п. 3):
 *
 * - **переименование** — через `rename(kind, id, text)`; совпадение
 *   нормализованного ключа с другой активной строкой не ошибка, а **слияние**
 *   (§4.1). Экран предупреждает о нём до сохранения и сообщает результат после,
 *   как на [`/catalog/categories`](catalog/categories.tsx:157);
 * - **архивация** — мягкое удаление: подтверждение объясняет, что история
 *   заказов и клиентов не меняется, а вариант можно вернуть повторным
 *   сохранением (§4.3);
 * - **создание** — идемпотентно: существующий ключ лишь поднимается, архивный
 *   воскресает ([`save*`](../data/repositories/presets.ts:92)).
 *
 * Экран не считает деньги, баланс и статусы и не обращается к базе напрямую:
 * чтение и инвалидация — в клиентском слое (§7.4, §7.5). На web без доступного
 * SQLite показываем честное «данные недоступны».
 */

/** Порядок секций: поводы первыми — они встречаются чаще. */
const PRESET_KINDS: readonly PresetKind[] = ['reason', 'date-title'];

export default function PresetRegistriesScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Реестры подсказок
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Управление подсказками работает на Android: Expo Go, эмулятор или установленная сборка. Web — режим предпросмотра вёрстки."
            actionTitle="К профилю"
            onAction={() => router.replace('/profile')}
          />
        </View>
      </SafeAreaView>
    );
  }

  return <PresetRegistriesContent />;
}

/** Сообщение о результате операции: текст и его смысл. */
interface PresetMessage {
  text: string;
  tone: 'success' | 'danger';
}

function PresetRegistriesContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  const [kind, setKind] = useState<PresetKind>('reason');
  const { rows, isLoading, isStale, isError, error, reload } = usePresetRows(kind);
  const { busy, rename, archive, create } = usePresetMutations();

  const [draft, setDraft] = useState('');
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [message, setMessage] = useState<PresetMessage | null>(null);

  /** Строка, которую сейчас переименовывают; `null` — лист закрыт. */
  const [renaming, setRenaming] = useState<PresetSuggestion | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | undefined>(undefined);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  const switchKind = (next: PresetKind) => {
    if (next === kind || busy) return;
    setKind(next);
    setMessage(null);
    setFormError(undefined);
  };

  const openRename = (row: PresetSuggestion) => {
    setRenaming(row);
    setRenameDraft(row.text);
    setRenameError(undefined);
  };

  const closeRename = () => {
    setRenaming(null);
    setRenameDraft('');
    setRenameError(undefined);
  };

  /**
   * Вариант, в который «сливается» вводимый текст: другая активная строка с тем
   * же нормализованным ключом. Слияние — не ошибка, но о нём предупреждаем до
   * сохранения (§4.1, §13).
   */
  const mergeTarget = useMemo(() => {
    if (renaming === null) return null;
    const draftKey = normalizePresetText(renameDraft);
    if (draftKey === '') return null;
    if (draftKey === renaming.normalized) return null;
    return (
      rows.find((row) => !row.archived && row.id !== renaming.id && row.normalized === draftKey) ??
      null
    );
  }, [renameDraft, renaming, rows]);

  const canSubmitCreate = !busy && normalizePresetText(draft) !== '';
  const canSubmitRename = !busy && normalizePresetText(renameDraft) !== '';

  const submitCreate = async () => {
    const text = draft.trim();
    if (normalizePresetText(text) === '') {
      setFormError('Введите текст, чтобы добавить вариант.');
      return;
    }
    setFormError(undefined);
    try {
      const preset = await create(kind, text);
      // `undefined` — повторный submit в полёте: первая запись уже идёт.
      if (preset === undefined) return;
      setDraft('');
      setMessage({
        text: preset.archived
          ? `«${preset.text}» снова в подсказках.`
          : `«${preset.text}» добавлено. ${presetUsageLabel(preset.usageCount)}.`,
        tone: 'success',
      });
    } catch (writeError) {
      setFormError(presetWriteError(writeError));
    }
  };

  const submitRename = async () => {
    if (renaming === null) return;
    if (normalizePresetText(renameDraft) === '') {
      setRenameError('Введите текст варианта.');
      return;
    }

    const from = renaming.text;
    const merging = mergeTarget;
    setRenameError(undefined);
    try {
      const result: PresetRenameResult | undefined = await rename(
        kind,
        renaming.id,
        renameDraft.trim(),
      );
      if (result === undefined) return;
      closeRename();
      setMessage(
        merging !== null
          ? {
              text: `«${from}» объединено с «${result.preset.text}». Теперь ${presetUsageLabel(result.preset.usageCount)}.`,
              tone: 'success',
            }
          : { text: `Переименовано в «${result.preset.text}».`, tone: 'success' },
      );
      if (merging !== null) {
        Alert.alert(
          'Подсказки объединены',
          `«${from}» слилось с уже существующим вариантом «${result.preset.text}». Осталась одна строка, счётчики сложены.`,
        );
      }
    } catch (writeError) {
      setRenameError(presetWriteError(writeError));
    }
  };

  const confirmArchive = (row: PresetSuggestion) => {
    const subject = kind === 'reason' ? 'повод' : 'название даты';
    Alert.alert(
      `Убрать ${subject} из подсказок?`,
      `«${row.text}» перестанет предлагаться подсказкой. Сохранённые заказы и клиенты не изменятся — снимки прошлых записей неприкосновенны. Вариант можно вернуть, сохранив тот же текст снова.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Убрать',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await archive(kind, row.id);
                setMessage({ text: `«${row.text}» убрано из подсказок.`, tone: 'success' });
              } catch (writeError) {
                setMessage({ text: presetWriteError(writeError), tone: 'danger' });
              }
            })();
          },
        },
      ],
    );
  };

  // Приём повторяет список клиентов ([(tabs)/clients.tsx](<(tabs)/clients.tsx:101>)):
  // «нет данных» отличаем от «ещё грузим» по флагу чтения, без `setState` в эффекте.
  const showInitialLoading = isLoading && rows.length === 0 && !isError;
  const isUpdating = isStale && rows.length > 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <FlashList
        style={styles.body}
        data={showInitialLoading || isError ? [] : rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={PresetSeparator}
        renderItem={({ item }) => (
          <PresetRow
            row={item}
            onRename={openRename}
            onArchive={confirmArchive}
            disabled={busy || item.archived}
          />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text
              accessibilityRole="button"
              accessibilityLabel="Назад"
              onPress={goBack}
              style={styles.back}
            >
              Назад
            </Text>
            <Text accessibilityRole="header" style={styles.title}>
              Реестры подсказок
            </Text>
            <Text style={styles.subtitle}>
              Здесь живут сохранённые поводы заказа и названия значимых дат. Их показывают подсказки
              в мастере заказа и в форме клиента; сами заказы и клиенты не меняются.
            </Text>

            <View accessibilityRole="tablist" style={styles.kindSwitch}>
              {PRESET_KINDS.map((candidate) => (
                <Chip
                  key={candidate}
                  label={presetKindShortLabel(candidate)}
                  selected={candidate === kind}
                  accessibilityLabel={`Реестр: ${presetKindTitle(candidate)}`}
                  accessibilityHint="Показывает список и операции этого реестра"
                  onPress={() => switchKind(candidate)}
                />
              ))}
            </View>

            <Text style={styles.sectionHint}>{presetKindDescription(kind)}</Text>

            <SuggestionVisibilityToggles kind={kind} />

            <Card style={styles.formCard}>
              <Field
                label={presetCreateLabel(kind)}
                value={draft}
                onChangeText={(value) => {
                  setDraft(value);
                  if (formError !== undefined) setFormError(undefined);
                }}
                placeholder={presetCreatePlaceholder(kind)}
                hint="Свободный текст: своего списка приложение не навязывает. Существующий вариант лишь поднимется в подсказках."
                error={formError}
              />
              <Button
                title="Добавить вариант"
                fullWidth
                loading={busy}
                disabled={!canSubmitCreate}
                onPress={() => void submitCreate()}
              />
            </Card>

            {message !== null ? (
              <Text
                accessibilityLiveRegion="polite"
                accessibilityRole={message.tone === 'danger' ? 'alert' : 'text'}
                style={message.tone === 'danger' ? styles.messageDanger : styles.messageSuccess}
              >
                {message.text}
              </Text>
            ) : null}

            {isUpdating ? (
              <Text accessibilityLiveRegion="polite" style={styles.updating}>
                Обновляем список…
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showInitialLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={theme.palette.cocoa500} />
              <Text style={styles.stateText}>Загружаем реестр…</Text>
            </View>
          ) : isError ? (
            <Card muted style={styles.stateCard}>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось загрузить список
              </Text>
              <Text style={styles.stateText}>{presetReadError(error)}</Text>
              <Button
                title="Повторить загрузку"
                variant="secondary"
                onPress={() => void reload()}
              />
            </Card>
          ) : (
            <EmptyState title={presetEmptyTitle(kind)} description={presetEmptyDescription(kind)} />
          )
        }
      />

      <Sheet
        visible={renaming !== null}
        title="Переименовать вариант"
        onClose={closeRename}
        footer={
          <Button
            title="Сохранить"
            fullWidth
            loading={busy}
            disabled={!canSubmitRename}
            onPress={() => void submitRename()}
          />
        }
      >
        <Field
          label="Новый текст"
          required
          value={renameDraft}
          onChangeText={(value) => {
            setRenameDraft(value);
            if (renameError !== undefined) setRenameError(undefined);
          }}
          placeholder={presetCreatePlaceholder(kind)}
          hint="Подсказки в мастере и форме клиента покажут новый текст. Пустой текст недопустим."
          error={renameError}
        />
        {mergeTarget !== null ? (
          <Text accessibilityLiveRegion="polite" style={styles.mergeHint}>
            Такой вариант уже есть: строки объединятся в «{mergeTarget.text}», счётчики
            использования сложатся. Это не ошибка — в итоге останется одна строка.
          </Text>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

/**
 * Переключатели показа подсказок (§6, решение 6.2: два раздельных флага,
 * дефолт `true` воспроизводит текущее поведение).
 *
 * Запись идёт через `api.setSetting` — так же, как на экране настроек календаря:
 * снимок настроек обновляется сразу, и хуки подсказок немедленно начинают (или
 * перестают) отдавать список (§6, гейт — единая точка в хуках).
 */
function SuggestionVisibilityToggles({ kind }: { kind: PresetKind }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const api = useOrdersStore();
  const reasonEnabled = useSetting('reason_suggestions_enabled');
  const dateTitleEnabled = useSetting('date_title_suggestions_enabled');

  const isReason = kind === 'reason';
  const enabled = isReason ? reasonEnabled : dateTitleEnabled;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.setSetting(
        isReason ? 'reason_suggestions_enabled' : 'date_title_suggestions_enabled',
        next,
      );
    } catch {
      setError('Не удалось изменить настройку. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card muted style={styles.toggleCard}>
      <View style={styles.switchRow}>
        <View style={styles.switchTextBlock}>
          <Text style={styles.switchLabel}>
            {isReason ? 'Показывать подсказки поводов' : 'Показывать подсказки названий дат'}
          </Text>
          <Text style={styles.switchHint}>
            Когда выключено, подсказки не показываются (и новые варианты не накапливаются
            автоматически). Сами заказы и клиенты не меняются.
          </Text>
        </View>
        <Switch
          value={enabled}
          disabled={busy}
          accessibilityLabel={
            isReason ? 'Показывать подсказки поводов' : 'Показывать подсказки названий дат'
          }
          onValueChange={(next) => void change(next)}
        />
      </View>
      {error !== null ? (
        <Text accessibilityRole="alert" style={styles.messageDanger}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

/** Промежуток между карточками реестра: списку нужен воздух. */
function PresetSeparator() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    panel: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.xs },
    title: { color: theme.palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
    subtitle: { color: theme.palette.cocoa700, fontSize: fontSize.small, lineHeight: 20 },
    back: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa500,
      minHeight: hitSlopSize,
      textAlignVertical: 'center',
    },
    body: { flex: 1 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, paddingTop: spacing.sm },
    header: { gap: spacing.sm, paddingBottom: spacing.md },
    kindSwitch: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
    sectionHint: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.cocoa700 },
    formCard: { gap: spacing.md },
    toggleCard: { gap: spacing.sm },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    switchTextBlock: { flexShrink: 1 },
    switchLabel: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    switchHint: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.textMuted },
    messageSuccess: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.success },
    messageDanger: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.danger },
    updating: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      paddingTop: spacing.xs,
    },
    centered: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
    stateCard: { gap: spacing.sm },
    stateText: { color: theme.palette.cocoa700, fontSize: fontSize.body, lineHeight: 22 },
    errorTitle: { color: theme.palette.danger, fontSize: fontSize.subtitle, fontWeight: '600' },
    separator: { height: spacing.sm },
    mergeHint: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.warning },
  });
