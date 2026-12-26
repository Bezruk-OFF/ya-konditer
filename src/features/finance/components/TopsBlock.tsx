/**
 * Топы изделий и клиентов (этап 5, фаза 5.4, §7.2).
 *
 * Два списка — топ-5 изделий и топ-5 клиентов по выручке периода. Строки
 * считает чистая модель [`topProductRows()`](../financeView.ts:860) и
 * [`topClientRows()`](../financeView.ts:875) из готовых доменных топов: второй
 * формулы группировки нет.
 *
 * ПЕРЕСМОТР (EDIT-31, §5.2): под названием изделия — СПИСОК подписей
 * `row.details` (до трёх «Продано: 1,5 кг» по единицам отображения), а не одна
 * строка. Изделие показывается один раз, сумма справа — одна общая по всем
 * единицам; порядок и нормализация единиц — целиком в домене.
 *
 * Пустые топы не молчат: объясняют, что покажут, и предлагают выбрать период
 * или оформить заказ (правило §7.2).
 */

import { StyleSheet, Text, View } from 'react-native';

import type { TopClient, TopProduct } from '@/domain/finance';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { topClientRows, topProductRows, type TopRow } from '../financeView';

export type TopsBlockProps = {
  products: readonly TopProduct[];
  clients: readonly TopClient[];
  onChangePeriod?: () => void;
};

export function TopsBlock({ products, clients, onChangePeriod }: TopsBlockProps) {
  return (
    <>
      <TopList
        title="Топ изделий"
        emptyTitle="Пока нет данных по изделиям"
        emptyDescription="Изделия появятся здесь после заказов за выбранный период."
        rows={topProductRows(products)}
        onChangePeriod={onChangePeriod}
      />
      <TopList
        title="Топ клиентов"
        emptyTitle="Пока нет данных по клиентам"
        emptyDescription="Клиенты появятся здесь после заказов за выбранный период."
        rows={topClientRows(clients)}
        onChangePeriod={onChangePeriod}
      />
    </>
  );
}

function TopList({
  title,
  emptyTitle,
  emptyDescription,
  rows,
  onChangePeriod,
}: {
  title: string;
  emptyTitle: string;
  emptyDescription: string;
  rows: TopRow[];
  onChangePeriod?: () => void;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <Card>
      <Text style={styles.title}>{title}</Text>
      {rows.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          {...(onChangePeriod === undefined
            ? {}
            : { actionTitle: 'Выбрать период', onAction: onChangePeriod })}
        />
      ) : (
        <View style={styles.list}>
          {rows.map((row, index) => (
            <View key={row.key} style={styles.row}>
              <Text style={styles.rank}>{index + 1}</Text>
              <View style={styles.info}>
                <Text style={styles.name}>{row.title}</Text>
                {row.details.length > 0 ? (
                  <View style={styles.details}>
                    {row.details.map((line) => (
                      <Text key={line} numberOfLines={1} style={styles.subtitle}>
                        {line}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
              <MoneyText value={row.value} tone="default" />
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    list: { marginTop: spacing.md, gap: spacing.sm },
    row: {
      flexDirection: 'row',
      // Выравнивание по верхней линии: номер, название изделия и сумма читаются
      // ОДНОЙ строкой, а подписи «Продано» уходят под них. При `center` номер и
      // сумма «плавали» по центру блока «название + подписи» (визуальный гейт).
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    rank: {
      minWidth: spacing.xl,
      fontSize: fontSize.body,
      fontWeight: '700',
      color: theme.palette.caramel,
      textAlign: 'center',
    },
    info: { flex: 1, minWidth: 0, gap: 2 },
    name: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    // Подписи «Продано» идут одним блоком вплотную: длинное название
    // переносится само, а строки единиц читаются как связка (§5.2).
    details: { gap: 2 },
    subtitle: { fontSize: fontSize.caption, color: theme.palette.textMuted },
  });
