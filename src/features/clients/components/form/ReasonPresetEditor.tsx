import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { useReasonSuggestions, useSaveReasonPreset } from '../../hooks';
import { ChoiceButton } from './ChoiceButton';

/**
 * Сохранение повода заказа как подсказки из формы клиента (§4
 * `plans/STAGE-3-CLIENTS.md`, решение №7).
 *
 * Спецификация требует, чтобы действие «Сохранить повод» было доступно и из
 * формы заказа, и из формы клиента. Мастер заказа сохраняет повод вместе с
 * заказом; здесь — **отдельное явное действие**: оно наполняет реестр
 * `order_reason_presets`, не создавая заказ и не меняя прежние заказы. Отмена
 * формы вариант не создаёт: запись происходит только по нажатию кнопки.
 *
 * Закрытого справочника нет: список ниже — подсказки из сохранённых вариантов,
 * отсортированные репозиторием по частоте и свежести. Нажатие подставляет текст
 * в поле, чтобы кондитер мог поправить и сохранить новую формулировку.
 */
export function ReasonPresetEditor() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const suggestions = useReasonSuggestions();
  const saveReason = useSaveReasonPreset();

  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedText, setSavedText] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();

  const submit = useCallback(async () => {
    const text = value.trim();
    if (text === '') {
      setError('Введите повод, чтобы сохранить его как подсказку.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await saveReason(text);
      setSavedText(text);
      setValue('');
    } catch {
      setError('Не удалось сохранить повод. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }, [saveReason, value]);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Поводы заказа</Text>
      <Text style={styles.hint}>
        Сохраните частый повод — он появится подсказкой при оформлении заказов. Список общий с
        мастером заказа; заказ здесь не создаётся.
      </Text>

      <Field
        label="Новый повод"
        value={value}
        onChangeText={(text) => {
          setValue(text);
          if (error !== undefined) setError(undefined);
        }}
        placeholder="Например, день рождения"
        hint="Свободный текст: своего списка поводов приложение не навязывает."
        error={error}
      />

      <View style={styles.controls}>
        <Button title="Сохранить повод" onPress={() => void submit()} loading={busy} />
      </View>

      {savedText !== null ? (
        <Text accessibilityLiveRegion="polite" style={styles.saved}>
          Повод «{savedText}» сохранён как подсказка.
        </Text>
      ) : null}

      {suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          <Text style={styles.suggestionLabel}>Сохранённые поводы:</Text>
          <View style={styles.suggestionRow}>
            {suggestions.slice(0, 8).map((suggestion) => (
              <ChoiceButton
                key={suggestion.id}
                label={suggestion.text}
                accessibilityLabel={`Подставить повод ${suggestion.text}`}
                onPress={() => {
                  setValue(suggestion.text);
                  setError(undefined);
                }}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    sectionTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    controls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    saved: { fontSize: fontSize.small, color: theme.palette.success, lineHeight: 20 },
    suggestions: { gap: spacing.xs },
    suggestionLabel: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    suggestionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
