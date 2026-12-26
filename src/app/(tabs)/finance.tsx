/**
 * Экран «Финансы» — этап 5, фаза 5.4, §7.2 `plans/STAGE-5-FINANCE.md`.
 *
 * Период выбирается одним из вариантов (день/неделя/месяц/год/произвольный);
 * границы считает домен [`normalizePeriod()`](../../domain/finance.ts:120), а не
 * экран. Данные приходят из кэша финансов ([`hooks.ts`](../../features/finance/hooks.ts:62)):
 * сводка, ряд выручки по месяцам и топы. Ни одна сумма не считается на экране —
 * второй формулы нет.
 *
 * Состав (§7.2): период, сводка (изделия отдельно от доставки, получено,
 * остаток, средний чек, число заказов), график выручки по месяцам, топы изделий
 * и клиентов, расходы по категориям с вводом общих расходов, налог НПД и чистая
 * прибыль с расшифровкой, заготовки экспорта (CSV/JSON — фаза 5.5).
 *
 * На web без доступного SQLite показываем честное «данные недоступны»: экран
 * не монтирует чтения, которые невозможно выполнить.
 */

import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import type { ExpenseView } from '@/data/repositories/expenses';
import { normalizePeriod, revenueBreakdown, type FinancePeriodKind } from '@/domain/finance';
import { addDaysToDateOnly, formatDateRange, type DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  useFinanceSummary,
  useFinanceTops,
  useIncomeSeries,
  useSaveExpense,
} from '@/features/finance/hooks';
import { availableYears } from '@/features/finance/financeView';
import { useFinanceExport } from '@/features/finance/useExport';
import { useGeneralExpenses } from '@/features/finance/useGeneralExpenses';
import { BreakdownPie } from '@/features/finance/components/BreakdownPie';
import { ExpensesBlock } from '@/features/finance/components/ExpensesBlock';
import { ExpenseFormSheet } from '@/features/finance/components/ExpenseFormSheet';
import { ExportBlock } from '@/features/finance/components/ExportBlock';
import { PeriodSelector } from '@/features/finance/components/PeriodSelector';
import { ProfitBlock } from '@/features/finance/components/ProfitBlock';
import { IncomeChart } from '@/features/finance/components/IncomeChart';
import { SummaryBlock } from '@/features/finance/components/SummaryBlock';
import { TopsBlock } from '@/features/finance/components/TopsBlock';
import { FINANCE_DEFAULT_TOP_LIMIT } from '@/features/finance/keys';
import { parseExpenseDraft, type ExpenseDraft } from '@/features/finance/expenseDraft';
import { useSetting, useToday } from '@/features/orders/hooks';

export default function FinanceScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        {/* Шапка — над прокруткой, тем же видом, что и в рабочей ветке. */}
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Финансы
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Финансы считаются по локальной базе на Android: Expo Go, эмулятор или установленная сборка. Web — режим предпросмотра вёрстки."
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <FinanceContent />;
}

function FinanceContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const today = useToday();
  const basis = useSetting('revenue_basis');

  const [kind, setKind] = useState<FinancePeriodKind>('month');
  const [anchor, setAnchor] = useState<DateOnly>(today);
  const [customFrom, setCustomFrom] = useState<DateOnly>(() => addDaysToDateOnly(today, -29));
  const [customTo, setCustomTo] = useState<DateOnly>(today);

  // Границы периода нормализует домен: экран не повторяет это правило.
  const period = useMemo(
    () =>
      normalizePeriod(
        kind === 'custom' ? { kind, from: customFrom, to: customTo } : { kind, anchor },
        today,
      ),
    [kind, anchor, customFrom, customTo, today],
  );

  const summaryQuery = useFinanceSummary(period, basis);
  // ПЕРЕСМОТР (правка №3, EDIT-30 §5.3): ряд «доход» НЕ зависит от периода
  // экрана — диапазон шкалы считается по фактическим продажам, поэтому хук
  // ключуется только базой выручки. Смена периода диаграмму не перечитывает.
  const income = useIncomeSeries(basis, today);
  // ПЕРЕСМОТР (правка №38, EDIT-38 §4.3): годы статистики — из ряда «Мои доходы»
  // (`IncomeSeries.years`). Новых чтений и формул нет: список лишь приводит годы
  // к порядку показа. Пустой ряд — лист «Месяц/Год» честно скажет «нет статистики».
  const statYears = useMemo(() => availableYears(income.series?.years.map((y) => y.year) ?? []), [
    income.series,
  ]);
  const topsQuery = useFinanceTops(period, FINANCE_DEFAULT_TOP_LIMIT, basis);
  const general = useGeneralExpenses(period);
  const save = useSaveExpense();
  const financeExport = useFinanceExport(period, basis);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseView | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const summary = summaryQuery.summary;
  const isLoading = !summaryQuery.settled && summary === undefined;
  const isError = summaryQuery.isError;

  // ПЕРЕСМОТР (правка №8, EDIT-13 §4.3): разложение выручки — производное УЖЕ
  // прочитанной сводки. Второго чтения и новых ключей кэша нет: смена периода
  // и `revenue_basis` перестраивают пирог автоматически (сводка читается по ним).
  const breakdown = useMemo(
    () => (summary === undefined ? undefined : revenueBreakdown(summary)),
    [summary],
  );

  const openAdd = () => {
    setEditing(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (expense: ExpenseView) => {
    setEditing(expense);
    setFormError(null);
    setFormOpen(true);
  };

  const submitExpense = async (draft: ExpenseDraft) => {
    const parsed = parseExpenseDraft(draft, { orderId: null, todayDate: today });
    if (parsed.input === null) return;

    setFormError(null);
    try {
      if (editing === null) await save.submit(parsed.input);
      else await save.update(editing.id, parsed.input);
      setFormOpen(false);
      setEditing(null);
    } catch {
      setFormError('Не удалось сохранить расход. Ввод сохранён — попробуйте ещё раз.');
    }
  };

  const removeExpense = (expense: ExpenseView) => {
    const runRemove = async () => {
      try {
        await save.remove(expense.id);
      } catch {
        setFormError('Не удалось удалить расход. Попробуйте ещё раз.');
      }
    };

    if (typeof Alert.alert !== 'function') {
      void runRemove();
      return;
    }

    Alert.alert('Удалить расход?', 'Строка расхода будет удалена безвозвратно.', [
      { text: 'Оставить', style: 'cancel' },
      { text: 'Удалить', style: 'destructive', onPress: () => void runRemove() },
    ]);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {/*
        ПЕРЕСМОТР (правка №3, EDIT-32 §4.1): заголовок вынесен из `ScrollView`
        в фиксированную шапку над прокруткой (образец EDIT-15/EDIT-16) — он не
        уезжает. Подзаголовок «Сколько заработали…» удалён: у остальных
        таб-экранов заголовок идёт без поясняющей строки.
      */}
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          Финансы
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PeriodSelector
          kind={kind}
          period={period}
          anchor={anchor}
          years={statYears}
          onSelectKind={setKind}
          onSelectAnchor={setAnchor}
          onSelectFrom={setCustomFrom}
          onSelectTo={setCustomTo}
        />

        {isLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Считаем финансы…</Text>
          </View>
        ) : isError ? (
          <Card muted>
            <Text accessibilityRole="alert" style={styles.errorTitle}>
              Не удалось прочитать финансы
            </Text>
            <Text style={styles.stateText}>
              Локальная база не ответила. Проверьте устройство и повторите чтение.
            </Text>
            <Button
              title="Повторить"
              variant="secondary"
              onPress={() => void summaryQuery.reload()}
              style={styles.retry}
            />
          </Card>
        ) : summary === undefined ? (
          <EmptyState
            title="Данных за период нет"
            description="Выберите другой период — сводка, график и топы появятся после первого заказа."
            actionTitle="Показать месяц"
            onAction={() => setKind('month')}
          />
        ) : (
          <>
            {summaryQuery.isStale ? (
              <Text accessibilityLiveRegion="polite" style={styles.updating}>
                Обновляем данные…
              </Text>
            ) : null}

            <SummaryBlock summary={summary} />

            <IncomeChart series={income.series} today={today} settled={income.settled} />

            {breakdown !== undefined ? (
              <BreakdownPie breakdown={breakdown} onChangePeriod={() => setKind('year')} />
            ) : null}

            <TopsBlock
              products={topsQuery.products}
              clients={topsQuery.clients}
              onChangePeriod={() => setKind('year')}
            />

            <ExpensesBlock
              byCategory={summary.expenses.byCategory}
              total={summary.expenses.total}
              rows={general.rows}
              isLoading={general.isLoading}
              onChangePeriod={() => setKind('year')}
              onAdd={openAdd}
              onEdit={openEdit}
              onRemove={removeExpense}
            />

            <ProfitBlock tax={summary.tax} profit={summary.profit} />

            <ExportBlock
              busy={financeExport.busy}
              message={financeExport.message}
              error={financeExport.error}
              onExportCsv={() => void financeExport.exportCsv()}
              onExportBackup={() => void financeExport.exportBackup()}
            />
          </>
        )}

        <Text style={styles.footnote}>
          Период: {formatDateRange(period.from, period.to)}. Расчёты информационные и не заменяют
          отчётность.
        </Text>
      </ScrollView>

      <ExpenseFormSheet
        visible={formOpen}
        title={editing === null ? 'Новый общий расход' : 'Изменить расход'}
        expense={editing}
        orderId={null}
        today={today}
        busy={save.busy}
        error={formError}
        onClose={() => {
          if (save.busy) return;
          setFormOpen(false);
          setEditing(null);
        }}
        onSubmit={(draft) => void submitExpense(draft)}
      />
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    /** Фиксированная шапка над прокруткой: фон и нижняя линия отделяют её от списка. */
    header: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      backgroundColor: theme.palette.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.palette.border,
    },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    centered: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted, lineHeight: 22 },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    retry: { marginTop: spacing.md },
    updating: { fontSize: fontSize.small, color: theme.palette.textMuted },
    footnote: {
      marginTop: spacing.md,
      fontSize: fontSize.small,
      color: theme.palette.textMuted,
      lineHeight: 20,
    },
  });
