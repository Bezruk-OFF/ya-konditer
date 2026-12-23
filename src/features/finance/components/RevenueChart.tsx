/**
 * График выручки по месяцам (этап 5, фаза 5.4, §7.2).
 *
 * Столбцы предоставляет существующий [`react-native-gifted-charts`](https://gifted-charts.web.app/api/bar-chart/props)
 * (уже в зависимостях): новых пакетов не вводим. Месяцы без заказов приходят
 * точками с нулём из домена [`monthlyRevenueSeries()`](../../../domain/finance.ts:512),
 * поэтому разрыв в графике не появляется — низкий столбец честно значит
 * «выручки не было».
 *
 * Компонент презентационный: точки и максимум шкалы считает чистая модель
 * [`revenueChartPoints()`](../financeView.ts:210). Если выручки за период нет,
 * график не рисуется — пустое состояние объясняет следующий шаг (правило §7.2).
 */

import { StyleSheet, Text, View } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';

import type { MonthlyRevenuePoint } from '@/domain/finance';
import { formatKopecks } from '@/domain/money';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { chartMaxValue, hasRevenue, revenueChartPoints } from '../financeView';

export type RevenueChartProps = {
  points: readonly MonthlyRevenuePoint[];
  /** Действие пустого состояния: предложить выбрать другой период. */
  onChangePeriod?: () => void;
};

/**
 * Ширина одного столбца в точках. Небольшая высота и разреженные подписи
 * держат график читаемым на бюджетном Android (§7.2, риск «график тормозит»).
 */
const BAR_WIDTH = 24;
const CHART_HEIGHT = 160;

export function RevenueChart({ points, onChangePeriod }: RevenueChartProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета графика — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const chartPoints = revenueChartPoints(points);
  const maxValue = chartMaxValue(chartPoints);

  if (!hasRevenue(chartPoints)) {
    return (
      <Card>
        <Text style={styles.title}>Выручка по месяцам</Text>
        <EmptyState
          title="За этот период выручки нет"
          description="Выберите другой период или оформите заказ — выручка появится здесь по месяцам."
          {...(onChangePeriod === undefined
            ? {}
            : { actionTitle: 'Выбрать период', onAction: onChangePeriod })}
        />
      </Card>
    );
  }

  const data = chartPoints.map((point) => ({
    value: point.value,
    label: point.label,
    frontColor: theme.palette.caramel,
  }));

  return (
    <Card>
      <Text style={styles.title}>Выручка по месяцам</Text>
      <Text style={styles.subtitle}>Наведите пальцем на столбец, чтобы увидеть сумму.</Text>

      {/* График декоративен для скринридера: те же цифры перечислены списком ниже. */}
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.chart}>
        <BarChart
          data={data}
          height={CHART_HEIGHT}
          barWidth={BAR_WIDTH}
          spacing={spacing.lg}
          initialSpacing={spacing.md}
          endSpacing={spacing.md}
          maxValue={maxValue}
          noOfSections={4}
          roundedTop
          hideRules
          yAxisThickness={0}
          xAxisColor={theme.palette.borderStrong}
          yAxisTextStyle={styles.axisText}
          xAxisLabelTextStyle={styles.axisText}
          formatYLabel={(label) => `${formatKopecks(Number(label) * 100, { withSymbol: false })}`}
          frontColor={theme.palette.caramel}
          isAnimated={false}
        />
      </View>

      <View style={styles.legend}>
        {chartPoints.map((point) => (
          <View key={point.month} style={styles.legendRow}>
            <Text style={styles.legendMonth}>{point.accessibilityLabel}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    subtitle: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.textMuted },
    chart: { marginTop: spacing.lg, overflow: 'hidden' },
    axisText: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    legend: { marginTop: spacing.md, gap: spacing.xs },
    legendRow: { flexDirection: 'row', justifyContent: 'space-between' },
    legendMonth: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
  });
