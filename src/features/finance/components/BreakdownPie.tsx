/**
 * Круговая диаграмма разложения выручки (правка №8, EDIT-13 §4.2).
 *
 * Презентационный компонент: принимает готовое разложение
 * [`revenueBreakdown()`](../../../domain/finance.ts:935) из сводки периода и
 * рисует кольцо из [`PieChart`](node_modules/react-native-gifted-charts/src/PieChart/index.tsx:8)
 * плюс легенду-маркеры. Ни одна финансовая формула не повторяется: секторы,
 * выноски и легенда приходят из чистой модели [`sectorChartItems()`](../financeView.ts:1),
 * [`sectorCallouts()`](../financeView.ts:1) и [`sectorLegendLines()`](../financeView.ts:1).
 *
 * ПЕРЕСМОТР (правка №8, EDIT-13, решения заказчика от 2026-12-24). Прежний
 * вариант использовал цвета из runtime-палитры, печатал суммы в легенде и
 * подписи внутри круга — по макету принято иное: фиксированные цвета секторов
 * ([`SECTOR_COLORS`](../financeView.ts:376)), суммы вынесены за круг на ломаных
 * линиях-указателях без стрелок, а легенда стала двухколоночным списком
 * цветных маркеров без сумм и процентов. Прежние решения не удаляются молча.
 *
 * Разложение отвечает на вопрос «из чего состоит выручка периода», поэтому
 * сто процентов кольца — `revenue.total`, а «Не оплачено» — отдельный сектор.
 * Отрицательные секторы (убыток, переплата) не прячутся: площадь — по модулю,
 * знак «−» — в подписи выноски и легенде («Убыток»/«Переплата», §3.3).
 *
 * Тема EDIT-8: карточка, тексты и центр — из runtime-палитры
 * ([`useTheme`](../../../ui/ThemeProvider.tsx:1)/[`useThemedStyles`](../../../ui/useThemedStyles.ts:1)).
 * Цвета секторов намеренно фиксированы и от схемы не зависят (решение заказчика).
 */

import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { PieChart } from 'react-native-gifted-charts';
import Svg, { Polyline } from 'react-native-svg';

import type { RevenueBreakdown } from '@/domain/finance';
import { formatKopecks } from '@/domain/money';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  CALLOUT_LABEL_WIDTH,
  hasBreakdown,
  pieLayout,
  sectorCallouts,
  sectorChartItems,
  sectorLegendLines,
} from '../financeView';

export type BreakdownPieProps = {
  /** Готовое разложение выручки периода (производное сводки). */
  breakdown: RevenueBreakdown;
  /** Действие пустого состояния: предложить выбрать другой период. */
  onChangePeriod?: () => void;
};

export function BreakdownPie({ breakdown, onChangePeriod }: BreakdownPieProps) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  // Ширину блока измеряем на устройстве: от неё считается радиус круга и
  // геометрия выносок, поэтому ничего не выходит за границы карточки.
  const [containerWidth, setContainerWidth] = useState(0);
  const layout = useMemo(() => pieLayout(containerWidth), [containerWidth]);

  const items = useMemo(() => sectorChartItems(breakdown), [breakdown]);
  const callouts = useMemo(() => sectorCallouts(breakdown, layout), [breakdown, layout]);
  const legend = useMemo(() => sectorLegendLines(breakdown), [breakdown]);

  // Легенда — ДВА столбца (по три маркера): так шесть подписей укладываются
  // без переноса и обрезки текста даже на узком экране (решение заказчика).
  const legendColumns = useMemo(
    () => [
      legend.slice(0, Math.ceil(legend.length / 2)),
      legend.slice(Math.ceil(legend.length / 2)),
    ],
    [legend],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== containerWidth) setContainerWidth(next);
  };

  if (!hasBreakdown(breakdown)) {
    return (
      <Card>
        <Text accessibilityRole="header" style={styles.title}>
          Разложение выручки
        </Text>
        <EmptyState
          title="За этот период выручки нет"
          description="Выручки нет; расходы и убыток — в блоке прибыли ниже. Выберите другой период — разложение появится после первого заказа."
          {...(onChangePeriod === undefined
            ? {}
            : { actionTitle: 'Выбрать период', onAction: onChangePeriod })}
        />
      </Card>
    );
  }

  // Сдвиг секторов не задаём: из-за него нижние доли выходили за край кольца и
  // казались толще остальных. Ровный круг + белые радиальные разделители.
  const chartData = items.map((item) => ({
    value: item.value,
    color: item.color,
  }));

  const accessibilitySummary = callouts.map((callout) => callout.accessibilityLabel).join('; ');

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.title}>
        Разложение выручки
      </Text>
      <Text style={styles.subtitle}>
        Из чего сложилась выручка периода: себестоимость, расходы, налог, прибыль и остаток к
        получению.
      </Text>

      <View style={styles.chartArea} onLayout={onLayout}>
        {/* Кольцо и выноски читаются скринридером ОДНОЙ сводкой: цифры дублируют
            подписи, дробить их на десятки элементов не нужно. */}
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Разложение выручки. Выручка: ${formatKopecks(breakdown.total)}. ${accessibilitySummary}`}
          style={{ width: layout.width, height: layout.height }}
        >
          <View
            style={{
              position: 'absolute',
              left: layout.centerX - layout.radius,
              top: layout.centerY - layout.radius,
            }}
          >
            <PieChart
              data={chartData}
              donut
              radius={layout.radius}
              innerRadius={layout.radius * 0.58}
              // Белые радиальные разделители между секторами: визуально
              // разделяют круг на отдельные «отрезанные» куски (как в макете).
              strokeWidth={3}
              strokeColor={theme.palette.surface}
              innerCircleColor={theme.palette.surface}
              // Сумма БЕЗ знака рубля и по центру внутреннего круга: так она
              // занимает меньше места и не сбивает центр (решение заказчика).
              centerLabelComponent={() => (
                <View style={styles.center}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.centerValue}>
                    {formatKopecks(breakdown.total, { withSymbol: false })}
                  </Text>
                </View>
              )}
              isAnimated={false}
            />
          </View>

          <Svg width={layout.width} height={layout.height} style={styles.overlay}>
            {callouts.map((callout) => (
              <Polyline
                key={callout.kind}
                points={callout.points}
                fill="none"
                stroke={callout.color}
                strokeWidth={1.5}
              />
            ))}
          </Svg>

          {callouts.map((callout) => (
            <Text
              key={callout.kind}
              numberOfLines={1}
              adjustsFontSizeToFit
              // Минимум, до которого React Native ужимает шрифт: длинные суммы
              // вроде «1 000 000» теряют размер, но остаются целиком.
              minimumFontScale={0.6}
              style={[
                styles.callout,
                {
                  color: callout.color,
                  width: CALLOUT_LABEL_WIDTH,
                  left: callout.labelLeft,
                  top: callout.labelTop,
                },
              ]}
            >
              {callout.text}
            </Text>
          ))}
        </View>
      </View>

      <View style={styles.legend}>
        {legendColumns.map((column, index) => (
          <View key={`column-${index}`} style={styles.legendColumn}>
            {column.map((item) => (
              <View
                key={item.kind}
                accessible
                accessibilityLabel={item.accessibilityLabel}
                style={styles.legendItem}
              >
                <View style={[styles.legendMarker, { backgroundColor: item.color }]} />
                {/* Текст переносится по словам и НЕ обрезается: «Себестоимость
                    изделий» уходит на две строки, а не в многоточие. */}
                <Text style={styles.legendLabel}>{item.label}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Фабрика стилей от runtime-палитры (EDIT-8 §5.2). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    subtitle: { marginTop: spacing.xs, fontSize: fontSize.small, color: theme.palette.textMuted },
    chartArea: { marginTop: spacing.lg, alignItems: 'center' },
    overlay: { position: 'absolute', left: 0, top: 0 },
    center: { alignItems: 'center', justifyContent: 'center' },
    centerValue: { fontSize: fontSize.title, fontWeight: '700', color: theme.palette.cocoa900 },
    callout: {
      position: 'absolute',
      fontSize: fontSize.caption,
      fontWeight: '700',
      textAlign: 'center',
    },
    legend: { marginTop: spacing.lg, flexDirection: 'row' },
    legendColumn: { flex: 1, gap: spacing.sm },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    legendMarker: { width: 12, height: 12, borderRadius: 3 },
    legendLabel: { flex: 1, fontSize: fontSize.small, color: theme.palette.cocoa700 },
  });
