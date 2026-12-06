import { StyleSheet, Text, View } from 'react-native';

import { useOptionalDatabase } from '@/data/DatabaseProvider';
import { readDatabaseStatus } from '@/data/diagnostics';
import type { DatabaseStatus } from '@/data/diagnostics';
import { fontSize, palette, radius, spacing } from '@/ui/theme';

/**
 * Карточка состояния локальной базы данных.
 *
 * Существует потому, что база — самая невидимая часть приложения. Экраны
 * на этапе 1 заполнены заглушками, и «базы нет» выглядит ровно так же,
 * как «база есть, но данных ещё нет». Эта карточка показывает, что происходит
 * на самом деле: какие таблицы созданы, какие миграции применены, включена ли
 * проверка внешних ключей.
 *
 * Это инструмент разработчика, а не часть продукта. Он исчезнет, когда
 * на экране «Сегодня» появятся реальные заказы и деньги.
 */

/** Строка «подпись — значение» с выравниванием по краям. */
function Row({ label, value, dense = false }: { label: string; value: string; dense?: boolean }) {
  return (
    <View style={[styles.row, dense && styles.rowDense]}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

/**
 * Достаёт состояние базы.
 *
 * Ошибку чтения возвращает значением, а не исключением: карточка должна
 * показать проблему, а не обрушить экран, на котором она живёт.
 */
function loadStatus(database: ReturnType<typeof useOptionalDatabase>): {
  status: DatabaseStatus | null;
  error: string | null;
} {
  if (database === null) return { status: null, error: null };

  try {
    return { status: readDatabaseStatus(database), error: null };
  } catch (error) {
    return { status: null, error: error instanceof Error ? error.message : String(error) };
  }
}

export function DatabaseStatusCard() {
  const database = useOptionalDatabase();
  const { status, error } = loadStatus(database);

  // На web без кросс-изолированного контекста база не монтируется вовсе.
  // Объясняем причину, а не показываем «нет данных».
  if (database === null) {
    return (
      <Card
        title="База данных не подключена"
        tone="warning"
        note="Эта платформа — режим предпросмотра вёрстки. Данные работают на Android: откройте приложение в Expo Go, на эмуляторе или установите APK."
      />
    );
  }

  if (error !== null) {
    return <Card title="База подключена, но состояние не читается" tone="danger" note={error} />;
  }

  if (status === null) {
    return (
      <Card title="Состояние базы неизвестно" tone="warning" note="Запрос к базе не выполнился." />
    );
  }

  const tablesReady = status.tables.length;
  const migrationsReady = status.appliedMigrations.length;
  const appliedTags = status.appliedMigrations.map((migration) => migration.tag).join(', ');

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>База данных подключена</Text>
        <View style={[styles.badge, status.foreignKeysEnabled ? styles.badgeOk : styles.badgeWarn]}>
          <Text
            style={[
              styles.badgeText,
              status.foreignKeysEnabled ? styles.badgeTextOk : styles.badgeTextWarn,
            ]}
          >
            {status.foreignKeysEnabled ? 'внешние ключи вкл' : 'внешние ключи выкл'}
          </Text>
        </View>
      </View>

      <Row label="Таблиц создано" value={`${tablesReady} из 8`} />
      <Row
        label="Миграций применено"
        value={status.migrationsTableExists ? String(migrationsReady) : 'ни одной'}
      />
      <Row label="Строк в базе" value={String(status.totalRows)} />

      <Text style={styles.sectionTitle}>Таблицы</Text>
      {status.tables.map((table) => (
        <Row key={table.name} label={table.name} value={`${table.rowCount} строк`} dense />
      ))}

      {appliedTags !== '' ? (
        <>
          <Text style={styles.sectionTitle}>Применённые миграции</Text>
          <Text style={styles.migration}>{appliedTags}</Text>
        </>
      ) : null}

      <Text style={styles.footnote}>
        Ноль строк — это нормально: данные появятся, когда появятся заказы. Важно, что таблицы
        созданы и миграция применена.
      </Text>
    </View>
  );
}

/** Вспомогательная карточка для состояний «не подключено» и «ошибка». */
function Card({ title, note, tone }: { title: string; note: string; tone: 'warning' | 'danger' }) {
  const toneStyle = tone === 'danger' ? styles.toneDanger : styles.toneWarning;
  const titleStyle = tone === 'danger' ? styles.toneDangerText : styles.toneWarningText;

  return (
    <View style={[styles.card, toneStyle]}>
      <Text style={[styles.title, titleStyle]}>{title}</Text>
      <Text style={styles.note}>{note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    color: palette.cocoa900,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  badgeOk: {
    backgroundColor: palette.successSoft,
  },
  badgeWarn: {
    backgroundColor: palette.warningSoft,
  },
  badgeText: {
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  badgeTextOk: {
    color: palette.success,
  },
  badgeTextWarn: {
    color: palette.warning,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  rowDense: {
    marginTop: spacing.xs,
  },
  label: {
    fontSize: fontSize.small,
    color: palette.textMuted,
    flexShrink: 1,
  },
  value: {
    fontSize: fontSize.small,
    color: palette.cocoa900,
    fontWeight: '600',
  },
  sectionTitle: {
    marginTop: spacing.lg,
    fontSize: fontSize.caption,
    fontWeight: '700',
    color: palette.cocoa700,
    textTransform: 'uppercase',
  },
  migration: {
    marginTop: spacing.xs,
    fontSize: fontSize.small,
    color: palette.cocoa900,
  },
  footnote: {
    marginTop: spacing.lg,
    fontSize: fontSize.caption,
    lineHeight: 18,
    color: palette.textMuted,
  },
  note: {
    marginTop: spacing.sm,
    fontSize: fontSize.small,
    lineHeight: 20,
    color: palette.cocoa700,
  },
  toneWarning: {
    backgroundColor: palette.warningSoft,
    borderColor: 'transparent',
  },
  toneWarningText: {
    color: palette.warning,
  },
  toneDanger: {
    backgroundColor: palette.dangerSoft,
    borderColor: 'transparent',
  },
  toneDangerText: {
    color: palette.danger,
  },
});
