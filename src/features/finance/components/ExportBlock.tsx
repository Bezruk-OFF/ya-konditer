/**
 * Экспорт данных (этап 5, фазы 5.4–5.5, §7.2, §7.4).
 *
 * Блок подключает реальные действия экспорта: заказы за выбранный период в CSV
 * для Excel и полный бэкап всех данных (включая расходы) в JSON. Запись файла
 * и системный лист «Поделиться» выполняет [`useFinanceExport()`](../useExport.ts:55),
 * а построение содержимого — чистые функции [`export.ts`](../export.ts:1).
 *
 * Состояния честные: пока идёт запись, кнопки заблокированы и показывается
 * индикатор; после — либо подсказка «выберите, куда отправить», либо сообщение,
 * что файл готов (шаринг недоступен, например на web), либо понятная ошибка.
 */

import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import type { ExportKind } from '../useExport';

export type ExportBlockProps = {
  /** Идёт ли запись: какого файла ждём; `null` — простой. */
  busy: ExportKind | null;
  /** Сообщение об успехе: файл отправлен или готов к открытию. */
  message?: string | null;
  /** Сообщение об ошибке записи. */
  error?: string | null;
  /** Экспорт заказов периода в CSV. */
  onExportCsv: () => void;
  /** Полный бэкап всех данных в JSON. */
  onExportBackup: () => void;
};

export function ExportBlock({
  busy,
  message,
  error,
  onExportCsv,
  onExportBackup,
}: ExportBlockProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const isBusy = busy !== null;

  return (
    <Card>
      <Text style={styles.title}>Экспорт</Text>
      <Text style={styles.hint}>
        Заказы выбранного периода — в CSV для Excel. Полный бэкап — все данные приложения в одном
        файле JSON, включая расходы.
      </Text>

      <View style={styles.actions}>
        <Button
          title="Экспорт заказов в CSV"
          variant="secondary"
          loading={busy === 'csv'}
          disabled={isBusy}
          onPress={onExportCsv}
        />
        <Button
          title="Полный бэкап в JSON"
          variant="secondary"
          loading={busy === 'json'}
          disabled={isBusy}
          onPress={onExportBackup}
        />
      </View>

      {message !== null && message !== undefined ? (
        <Text accessibilityLiveRegion="polite" style={styles.success}>
          {message}
        </Text>
      ) : null}

      {error !== null && error !== undefined ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: {
      marginTop: spacing.xs,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
    actions: { marginTop: spacing.md, gap: spacing.sm },
    success: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      color: theme.palette.success,
      lineHeight: 20,
    },
    error: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      color: theme.palette.danger,
      lineHeight: 20,
    },
  });
