/**
 * График выручки/прибыли по месяцам (этап 5, фаза 5.4, §7.2;
 * правка №7 EDIT-12 §6.2).
 *
 * Столбцы предоставляет существующий [`react-native-gifted-charts`](https://gifted-charts.web.app/api/bar-chart/props)
 * (уже в зависимостях): новых пакетов не вводим. Месяцы без данных приходят
 * точками с нулём из домена [`monthlyRevenueSeries()`](../../../domain/finance.ts:555)
 * и [`monthlyProfitSeries()`](../../../domain/finance.ts:1), поэтому разрыв в
 * графике не появляется — низкий столбец честно значит «не было».
 *
 * ПЕРЕСМОТР (правка №7, EDIT-12 §6.2). Компонент по-прежнему презентационный,
 * но теперь принимает ОБА ряда (выручка и прибыль) и контролируемый режим из
 * экрана: заголовок, данные `BarChart`, пустое состояние и легенда следуют
 * выбранному режиму. Ряд прибыли может быть отрицательным: месяц-убыток
 * показывается столбцом вниз (`danger`) и знаком «−» в легенде, а не
 * приводится к нулю (§2, п. 7).
 *
 * Точки и максимум шкалы считают чистые модели
 * [`revenueChartPoints()`](../financeView.ts:256) и
 * [`profitChartPoints()`](../financeView.ts:1). Если в выбранном ряду нет
 * ненулевых точек, график не рисуется — пустое состояние объясняет следующий
 * шаг (правило §7.2).
 */

import { StyleSheet, Text, View } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';

import type { MonthlyProfitPoint, MonthlyRevenuePoint } from '@/domain/finance';
import { formatKopecks } from '@/domain/money';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  chartMaxValue,
  hasProfit,
  hasRevenue,
  profitChartMaxValue,
  profitChartMinValue,
  profitChartPoints,
  revenueChartPoints,
} from '../financeView';

/** Режим графика: какую метрику показывают одни и те же двенадцать столбцов. */
export type RevenueChartMode = 'revenue' | 'profit';

export type RevenueChartProps = {
  /** Ряд выручки по месяцам (готовые точки из домена). */
  points: readonly MonthlyRevenuePoint[];
  /** Ряд чистой прибыли по месяцам (готовые точки из домена; может быть < 0). */
  profitPoints: readonly MonthlyProfitPoint[];
  /** Выбранный режим — контролируемый проп: владелец выбора — экран (§2, п. 5). */
  mode: RevenueChartMode;
  /** Переключение режима. */
  onSelectMode: (mode: RevenueChartMode) => void;
  /** Действие пустого состояния: предложить выбрать другой период. */
  onChangePeriod?: () => void;
};

/**
 * Ширина одного столбца в точках. Небольшая высота и разреженные подписи
 * держат график читаемым на бюджетном Android (§7.2, риск «график тормозит»).
 */
const BAR_WIDTH = 24;
const CHART_HEIGHT = 160;

/** Подписи режимов на переключателе и в доступности. */
const MODE_LABELS: Record<RevenueChartMode, { label: string; hint: string }> = {
  revenue: { label: 'Выручка', hint: 'Показать выручку по месяцам' },
  profit: { label: 'Прибыль', hint: 'Показать чистую прибыль по месяцам' },
};

export function RevenueChart({
  points,
  profitPoints,
  mode,
  onSelectMode,
  onChangePeriod,
}: RevenueChartProps) {
  // ПЕРЕСМОТР (правка №7, EDIT-12 §6.2): стили и цвета обоих рядов — от
  // runtime-палитры EDIT-8; статический `palette` не используется.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  const revenuePoints = revenueChartPoints(points);
  const profit = profitChartPoints(profitPoints);
  const isProfit = mode === 'profit';

  const title = isProfit ? 'Прибыль по месяцам' : 'Выручка по месяцам';
  const hasData = isProfit ? hasProfit(profit) : hasRevenue(revenuePoints);

  const selectChips = (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Показатель графика"
      style={styles.modes}
    >
      {(['revenue', 'profit'] as const).map((option) => (
        <Chip
          key={option}
          label={MODE_LABELS[option].label}
          selected={mode === option}
          accessibilityLabel={`Показатель графика: ${MODE_LABELS[option].label}`}
          accessibilityHint={MODE_LABELS[option].hint}
          onPress={() => onSelectMode(option)}
        />
      ))}
    </View>
  );

  if (!hasData) {
    return (
      <Card>
        <Text style={styles.title}>{title}</Text>
        {selectChips}
        <EmptyState
          title={isProfit ? 'За этот период прибыли нет' : 'За этот период выручки нет'}
          description={
            isProfit
              ? 'Прибыль появляется после первых выручки, расходов и налога за месяц. Выберите другой период или оформите заказ.'
              : 'Выберите другой период или оформите заказ — выручка появится здесь по месяцам.'
          }
          {...(onChangePeriod === undefined
            ? {}
            : { actionTitle: 'Выбрать период', onAction: onChangePeriod })}
        />
      </Card>
    );
  }

  const maxValue = isProfit ? profitChartMaxValue(profit) : chartMaxValue(revenuePoints);
  // Убыточные месяцы: столбцы уходят ниже оси, легенда показывает знак «−».
  const minValue = isProfit ? profitChartMinValue(profit) : 0;

  const data = isProfit
    ? profit.map((point) => ({
        value: point.value,
        label: point.label,
        frontColor: point.isLoss ? theme.palette.danger : theme.palette.caramel,
      }))
    : revenuePoints.map((point) => ({
        value: point.value,
        label: point.label,
        frontColor: theme.palette.caramel,
      }));

  // Общая форма подписи легенды: у обоих рядов есть месяц и готовая подпись.
  const legendPoints: readonly { month: string; accessibilityLabel: string }[] = isProfit
    ? profit
    : revenuePoints;

  return (
    <Card>
      <Text style={styles.title}>{title}</Text>
      {selectChips}
      <Text style={styles.subtitle}>
        {isProfit
          ? 'Наведите пальцем на столбец, чтобы увидеть прибыль месяца. Красный столбец — убыток.'
          : 'Наведите пальцем на столбец, чтобы увидеть сумму.'}
      </Text>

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
          // Отрицательные значения прибыли: ось уходит ниже нуля, столбцы вниз.
          mostNegativeValue={minValue}
          noOfSections={4}
          noOfSectionsBelowXAxis={minValue < 0 ? 2 : 0}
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
        {legendPoints.map((point) => (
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
    modes: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    subtitle: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.textMuted },
    chart: { marginTop: spacing.lg, overflow: 'hidden' },
    axisText: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    legend: { marginTop: spacing.md, gap: spacing.xs },
    legendRow: { flexDirection: 'row', justifyContent: 'space-between' },
    legendMonth: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
  });
