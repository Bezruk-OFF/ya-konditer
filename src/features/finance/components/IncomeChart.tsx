/**
 * Блок «Мои доходы» — единая диаграмма выручки и прибыли (правка №3, EDIT-30 §5.2).
 *
 * Заменяет прежний [`RevenueChart`](RevenueChart.tsx:1) с режимами: теперь за
 * каждый месяц (или год) рядом стоят ДВА столбца — выручка (голубой `info`) и
 * прибыль (зелёный `success`, убыток — красный `danger`). Техника двойного
 * столбца (§2 п. 1): плоский `data` из двух `barDataItem` на месяц, наложение —
 * отрицательным per-item `spacing` у выручки, порядок слоёв — `side="right"`
 * (выручка сзади, прибыль спереди, §2 п. 2).
 *
 * Компонент презентационный: значения приходят готовыми из домена
 * ([`IncomeSeries`](../../../domain/finance.ts:847)) и не пересчитываются.
 * Годы — группировка ТОГО ЖЕ месячного ряда
 * ([`yearlyIncomeFromMonthly`](../../../domain/finance.ts:874)), без второго
 * источника. Модели пар столбцов и шкал — чистые
 * ([`incomeBarsForMonths`](../financeView.ts:1) и др.), проверяются Node-тестами.
 *
 * Состояние блока (режим «Месяц/Год», выбранная точка, видимость рядов) —
 * ВРЕМЕННОЕ (`useState`), а не сохранённая настройка (§2 п. 5): у блока нет
 * взаимодействия с другими блоками, ключей в реестре настроек не заводим.
 *
 * Диаграмма НЕ зависит от периода экрана (§2 п. 3): шкала всегда показывает
 * весь диапазон продаж, листается нативным горизонтальным свайпом. Цвета — из
 * runtime-палитры EDIT-8 ([`useTheme`](../../../ui/ThemeProvider.tsx:1)),
 * прямых импортов `palette` нет.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { BarChart } from 'react-native-gifted-charts';

import type { IncomeSeries } from '@/domain/finance';
import { formatKopecks } from '@/domain/money';
import { startOfMonthDateOnly, type DateOnly } from '@/lib/dates';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, hitSlopSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  incomeAxis,
  incomeBarsForMonths,
  incomeBarsForYears,
  incomeHasData,
  incomeSelectionTitle,
  type IncomeBarPair,
  type IncomeSelection,
  type IncomeVisibility,
} from '../financeView';

export type IncomeChartProps = {
  /** Ряд «доход»: готовые месячные точки выручки и прибыли из домена. */
  series: IncomeSeries | undefined;
  /** «Сегодня» для дефолта месяца/года и начального положения скролла. */
  today: DateOnly;
  /** Чтение завершилось: различаем «нет данных» и «ещё грузим». */
  settled: boolean;
};

/** Режим шкалы: месяцы или сгруппированные годы. */
type IncomeMode = 'month' | 'year';

/**
 * Геометрия двойного столбца (§2 п. 1). Шаг месяца = удвоенная ширина минус
 * перекрытие плюс промежуток между парами — по нему прокручиваем к месяцу.
 */
const BAR_WIDTH = 24;
const BAR_OVERLAP = 8;
const MONTH_GAP = spacing.lg;
const INITIAL_SPACING = spacing.md;
const CHART_HEIGHT = 160;
const MONTH_STEP = BAR_WIDTH * 2 - BAR_OVERLAP + MONTH_GAP;

/** Столбец диаграммы: значение в рублях, цвет своего ряда и обработчик выбора. */
type ChartBar = {
  key: string;
  value: number;
  frontColor: string;
  barWidth: number;
  spacing: number;
  label?: string;
  onPress: () => void;
};

/** Зажимает ключ месяца в границы диапазона продаж (§2 п. 6). */
function clampMonthKey(target: DateOnly, first: DateOnly, last: DateOnly): DateOnly {
  if (target < first) return first;
  if (target > last) return last;
  return target;
}

/** Зажимает год в границы годового диапазона (§2 п. 6). */
function clampYearKey(target: string, keys: readonly string[]): string {
  if (keys.length === 0) return target;
  const first = keys[0] as string;
  const last = keys[keys.length - 1] as string;
  if (target < first) return first;
  if (target > last) return last;
  return target;
}

export function IncomeChart({ series, today, settled }: IncomeChartProps) {
  // Цвета ряда — из runtime-палитры EDIT-8; статический `palette` не используется.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  // ── Состояние блока: режим, видимость рядов, выбранная точка (§2 п. 5) ──
  const [mode, setMode] = useState<IncomeMode>('month');
  const [visible, setVisible] = useState<IncomeVisibility>({ revenue: true, profit: true });
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const [selectedYearKey, setSelectedYearKey] = useState<string | null>(null);

  // ── Производные ряды: месяцы и годы одного и того же доменного ряда ──
  const monthPairs = useMemo(() => (series === undefined ? [] : incomeBarsForMonths(series)), [series]);
  // Годы — из домена отдельными сводками (не сумма месяцев): при базе
  // `payment_date` так совпадает с «Разложением выручки» за период «Год».
  const yearPoints = useMemo(() => series?.years ?? [], [series]);
  const yearPairs = useMemo(() => incomeBarsForYears(yearPoints), [yearPoints]);
  const yearKeys = useMemo(() => yearPoints.map((point) => point.year), [yearPoints]);

  // Дефолт «текущий месяц/год», ограниченный диапазоном продаж (§2 п. 6).
  const defaultMonthKey = useMemo<DateOnly>(
    () =>
      series === undefined
        ? startOfMonthDateOnly(today)
        : clampMonthKey(startOfMonthDateOnly(today), series.firstMonth, series.lastMonth),
    [series, today],
  );
  const defaultYearKey = useMemo(
    () => clampYearKey(today.slice(0, 4), yearKeys),
    [today, yearKeys],
  );

  // Выбор ПРОИЗВОДЕН от ряда: если сохранённый ключ исчез из текущих пар (смена
  // базы/диапазона), берём дефолт — без setState в эффекте (правило линтера).
  const monthKeyValid =
    selectedMonthKey !== null && monthPairs.some((pair) => pair.key === selectedMonthKey)
      ? selectedMonthKey
      : defaultMonthKey;
  const yearKeyValid =
    selectedYearKey !== null && yearPairs.some((pair) => pair.key === selectedYearKey)
      ? selectedYearKey
      : defaultYearKey;
  const monthKey = monthKeyValid;
  const yearKey = yearKeyValid;
  const selectedKey: string = mode === 'month' ? monthKey : yearKey;

  const selection: IncomeSelection = { mode, key: selectedKey };

  // Готовая точка выбранного месяца/года (копейки — для блока под графиком).
  const selectedPoint = useMemo(() => {
    if (mode === 'month') return series?.months.find((point) => point.month === monthKey);
    return yearPoints.find((point) => point.year === yearKey);
  }, [mode, monthKey, yearKey, series, yearPoints]);

  const pairs = mode === 'month' ? monthPairs : yearPairs;
  const hasData = incomeHasData(pairs, visible);
  // Шкала считается от фактических максимума и минимума видимых рядов: столько
  // секций ниже нуля, сколько нужно самому глубокому убытку (§5.1) — иначе
  // красные столбцы обрезаются.
  const axis = incomeAxis(pairs, visible);
  // Ширина области подписи оси: по умолчанию библиотека даёт всего 35 px, из-за
  // чего крупные суммы («12 000») обрезаются. Считаем от самой длинной подписи.
  const yAxisLabelWidth = useMemo(() => {
    const longest = Math.max(
      formatKopecks(axis.maxValue * 100, { withSymbol: false }).length,
      formatKopecks(axis.mostNegativeValue * 100, { withSymbol: false }).length,
    );
    return Math.min(spacing.sm + longest * 7, 96);
  }, [axis.maxValue, axis.mostNegativeValue]);
  const shouldRenderChart = settled && hasData && pairs.length > 0;

  // ── Сборка плоского `data`: по два столбца на пару (выручка + прибыль) ──
  const bars = useMemo<ChartBar[]>(() => {
    const isMonth = mode === 'month';
    const select = (key: string) => () => {
      if (isMonth) setSelectedMonthKey(key);
      else setSelectedYearKey(key);
    };

    return pairs.flatMap((pair: IncomeBarPair) => {
      // Скрытый ряд не исчезает из раскладки: прозрачный столбец держит место,
      // поэтому пары месяцев не «съезжают» при переключении тумблера.
      const revenueValue = visible.revenue ? pair.revenueRub : 0;
      const profitValue = visible.profit ? pair.profitRub : 0;
      const revenueColor = visible.revenue ? theme.palette.info : 'transparent';
      const profitColor = !visible.profit
        ? 'transparent'
        : profitValue < 0
          ? theme.palette.danger
          : theme.palette.success;
      // Подпись оси — у последнего видимого столбца пары: центрируется под ней.
      const labelOnProfit = visible.profit;

      const revenueBar: ChartBar = {
        key: `${pair.key}-r`,
        value: revenueValue,
        frontColor: revenueColor,
        barWidth: BAR_WIDTH,
        spacing: -BAR_OVERLAP,
        onPress: select(pair.key),
      };
      if (!labelOnProfit) revenueBar.label = pair.label;

      const profitBar: ChartBar = {
        key: `${pair.key}-p`,
        value: profitValue,
        frontColor: profitColor,
        barWidth: BAR_WIDTH,
        spacing: MONTH_GAP,
        onPress: select(pair.key),
      };
      if (labelOnProfit) profitBar.label = pair.label;

      return [revenueBar, profitBar];
    });
  }, [pairs, visible, mode, theme]);

  // ── Начальное положение скролла: к текущему месяцу/году с ограничением ──
  const scrollRef = useRef<{ scrollTo?: (options: { x: number; animated: boolean }) => void } | null>(
    null,
  );
  const [viewportWidth, setViewportWidth] = useState(0);
  // Подпись ряда, к которой уже спозиционирован скролл: смена базы/диапазона
  // или режима даёт новую подпись и разрешает перепозиционирование.
  const positionedSignature = useRef<string | null>(null);
  const seriesSignature = `${mode}|${pairs.length}|${pairs[0]?.key ?? ''}|${
    pairs[pairs.length - 1]?.key ?? ''
  }`;

  const onLayout = (event: LayoutChangeEvent) => {
    setViewportWidth(event.nativeEvent.layout.width);
  };

  useEffect(() => {
    if (!shouldRenderChart || viewportWidth === 0) return;
    if (positionedSignature.current === seriesSignature) return;
    positionedSignature.current = seriesSignature;

    const index = pairs.findIndex((pair) => pair.key === selectedKey);
    if (index < 0) return;

    // Центрируем выбранную пару; шаг месяца известен из геометрии (§2 п. 4).
    const x = Math.max(
      0,
      INITIAL_SPACING + index * MONTH_STEP + MONTH_STEP / 2 - viewportWidth / 2,
    );
    const timer = setTimeout(() => scrollRef.current?.scrollTo?.({ x, animated: false }), 0);
    return () => clearTimeout(timer);
    // Намеренно без `selectedKey`: свайп не должен сбрасываться при выборе точки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldRenderChart, viewportWidth, seriesSignature]);

  // ── Тумблеры рядов: минимум один ряд всегда виден (§5.2) ──
  const toggle = (row: keyof IncomeVisibility) => {
    setVisible((current) => {
      const next = { ...current, [row]: !current[row] };
      // Обе кнопки выключить нельзя: повторное «выкл» последнего ряда игнорируем.
      if (!next.revenue && !next.profit) return current;
      return next;
    });
  };

  const switchModeLabel = mode === 'month' ? 'Год' : 'Месяц';

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>
        Мои доходы
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Показать по ${switchModeLabel === 'Год' ? 'годам' : 'месяцам'}`}
        hitSlop={hitSlopSize / 2}
        onPress={() => setMode((current) => (current === 'month' ? 'year' : 'month'))}
        style={({ pressed }) => [styles.modeButton, pressed && styles.modeButtonPressed]}
      >
        <Text style={styles.modeButtonText}>{switchModeLabel}</Text>
      </Pressable>
    </View>
  );

  const toggles = (
    <View style={styles.toggles}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: visible.revenue }}
        accessibilityLabel="Выручка"
        accessibilityHint="Показать или скрыть столбцы выручки"
        hitSlop={hitSlopSize / 2}
        onPress={() => toggle('revenue')}
        style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
      >
        <Text
          style={[
            styles.toggleText,
            visible.revenue ? { color: theme.palette.info } : styles.toggleTextOff,
          ]}
        >
          Выручка
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: visible.profit }}
        accessibilityLabel="Прибыль"
        accessibilityHint="Показать или скрыть столбцы прибыли"
        hitSlop={hitSlopSize / 2}
        onPress={() => toggle('profit')}
        style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
      >
        <Text
          style={[
            styles.toggleText,
            visible.profit ? { color: theme.palette.success } : styles.toggleTextOff,
          ]}
        >
          Прибыль
        </Text>
      </Pressable>
    </View>
  );

  // Общий каркас: заголовок и тумблеры видны в любом состоянии (правило §7.2).
  const shell = (body: ReactNode) => (
    <Card>
      {header}
      {toggles}
      {body}
    </Card>
  );

  if (series === undefined && !settled) {
    return shell(
      <View style={styles.centered}>
        <ActivityIndicator color={theme.palette.cocoa500} />
        <Text style={styles.stateText}>Считаем доходы…</Text>
      </View>,
    );
  }

  if (!hasData) {
    return shell(
      <EmptyState
        title="Пока нет продаж"
        description="Диаграмма показывает выручку и прибыль по месяцам за всё время. Она появится здесь после первого заказа."
      />,
    );
  }

  return shell(
    <>
      {/* График декоративен для скринридера: цифры озвучивает блок ниже. */}
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        onLayout={onLayout}
        style={styles.chart}
      >
        <BarChart
          data={bars}
          scrollRef={scrollRef}
          height={CHART_HEIGHT}
          barWidth={BAR_WIDTH}
          spacing={MONTH_GAP}
          initialSpacing={INITIAL_SPACING}
          endSpacing={INITIAL_SPACING}
          // Порядок слоёв: без `side` выручка перекрыла бы прибыль; `side="right"`
          // снимает zIndex, и позже отрисованная прибыль ложится сверху (§2 п. 2).
          side="right"
          maxValue={axis.maxValue}
          mostNegativeValue={axis.mostNegativeValue}
          stepValue={axis.stepValue}
          negativeStepValue={axis.stepValue}
          noOfSections={axis.noOfSections}
          noOfSectionsBelowXAxis={axis.noOfSectionsBelowXAxis}
          // Запас сверху и снизу: подписи крайних секций оси не обрезаются.
          yAxisExtraHeight={spacing.md}
          overflowTop={spacing.md}
          roundedTop
          hideRules
          yAxisThickness={0}
          xAxisColor={theme.palette.borderStrong}
          yAxisTextStyle={styles.axisText}
          yAxisLabelWidth={yAxisLabelWidth}
          showFractionalValues={false}
          xAxisLabelTextStyle={styles.axisText}
          formatYLabel={(label) => formatKopecks(Number(label) * 100, { withSymbol: false })}
          frontColor={theme.palette.info}
          isAnimated={false}
          nestedScrollEnabled
        />
      </View>

      {/* Блок выбранного месяца/года: выручка и прибыль одновременно (§5.2). */}
      <View style={styles.selection}>
        <Text style={styles.selectionTitle}>{incomeSelectionTitle(selection)}</Text>
        <View style={styles.selectionRow}>
          <Text style={styles.selectionLabel}>Выручка</Text>
          <MoneyText
            value={selectedPoint?.revenue ?? 0}
            tone="default"
            style={styles.revenueValue}
          />
        </View>
        <View style={styles.selectionRow}>
          <Text style={styles.selectionLabel}>Прибыль</Text>
          <MoneyText
            value={selectedPoint?.profit ?? 0}
            tone={(selectedPoint?.profit ?? 0) < 0 ? 'danger' : 'success'}
          />
        </View>
      </View>
    </>,
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    modeButton: { paddingVertical: spacing.xs, paddingHorizontal: spacing.xs },
    modeButtonPressed: { opacity: 0.6 },
    modeButtonText: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.caramel },
    toggles: {
      flexDirection: 'row',
      gap: spacing.lg,
      marginTop: spacing.sm,
    },
    toggle: { paddingVertical: spacing.xs },
    togglePressed: { opacity: 0.6 },
    toggleText: { fontSize: fontSize.small, fontWeight: '600' },
    toggleTextOff: { color: theme.palette.textMuted },
    centered: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted },
    chart: { marginTop: spacing.lg, overflow: 'hidden' },
    axisText: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    selection: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: theme.palette.border,
      gap: spacing.xs,
    },
    selectionTitle: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    // Выручка — голубым (`info`): у [`MoneyText`](../../../ui/MoneyText.tsx:1) тона
    // `info` нет, поэтому цвет задаётся стилем, а не смысловым тоном.
    revenueValue: { color: theme.palette.info },
    selectionRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    selectionLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
  });
