/**
 * Календарь-лист выбора периода на экране «Финансы»
 * (правка №3, EDIT-32 §3.3; пересмотр подачи — EDIT-38 §3.4).
 *
 * Подвиды `single` по виду периода (`kind`):
 *
 * - `day` — календарь, подсвечен выбранный день; клик → `onPickSingle(date)`;
 * - `week` — тот же календарь, подсвечена ВСЯ неделя (пн–вс); опора — понедельник
 *   недели ([`weekRangeDateOnly`](../../../lib/dates.ts:160)), клик → `onPickSingle(from)`;
 * - `month` — сетка месяцев + ряд годов (`statYears`), клик → `onPickSingle('YYYY-MM-01')`;
 * - `year` — список годов (`years`), клик → `onPickSingle('YYYY-01-01')`;
 * - `custom` — две вкладки «Начало/Конец» (как в `EDIT-32`, без изменений).
 *
 * Сетка переиспользует общий презентационный [`MonthCalendar`](../../orders/components/MonthCalendar.tsx:1)
 * (фиксированная высота 6 недель), выбор месяца+года — [`MonthYearPicker`](../../orders/components/MonthYearPicker.tsx:1).
 * Клин по «Месяц Год» в шапке календаря открывает выбор месяца+года (под-режим
 * `monthYear`) в видах `day`/`week`/`custom`. Второй календарь не рисуется.
 */

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MonthCalendar, type MonthCalendarHighlight } from '@/features/orders/components/MonthCalendar';
import { MonthYearPicker } from '@/features/orders/components/MonthYearPicker';
import { periodError } from '@/features/orders/ordersList';
import { formatDateDots, today, weekRangeDateOnly } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import type { FinancePeriodKind } from '@/domain/finance';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { Sheet } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

import { periodOptionLabel } from '../financeView';

type RangeTab = 'from' | 'to';

export type FinancePeriodSheetProps = {
  visible: boolean;
  /** Вид периода: задаёт подвид выбора (`single`) или диапазон (`custom`). */
  kind: FinancePeriodKind;
  /** Для `kind` ≠ `custom`: текущая опора периода. */
  anchor: DateOnly;
  /** Для `kind='custom'`: текущая нижняя граница. */
  from: DateOnly;
  /** Для `kind='custom'`: текущая верхняя граница. */
  to: DateOnly;
  /** Годы со статистикой для подвида «Год». Пустой список — «нет статистики». */
  years: readonly string[];
  /** Годы со статистикой для ограничения выбора месяца+года. */
  statYears: readonly string[];
  onClose: () => void;
  /** Для `single`: выбранный день опоры (по нему домен считает границы). */
  onPickSingle: (date: DateOnly) => void;
  /** Для `custom`: подтверждённые границы. */
  onConfirmRange: (from: DateOnly, to: DateOnly) => void;
};

export function FinancePeriodSheet({
  visible,
  kind,
  anchor,
  from,
  to,
  years,
  statYears,
  onClose,
  onPickSingle,
  onConfirmRange,
}: FinancePeriodSheetProps) {
  // Черновик инициализируется из пропсов при каждом открытии: ключ пересоздаёт
  // вложенный компонент, поэтому закрытие не портит выбор (приём EDIT-32).
  const draftKey = kind === 'custom' ? `${from}|${to}` : anchor;

  return (
    <Sheet visible={visible} title={periodOptionLabel(kind)} onClose={onClose}>
      {visible ? (
        <FinancePeriodSheetInner
          key={draftKey}
          kind={kind}
          anchor={anchor}
          from={from}
          to={to}
          years={years}
          statYears={statYears}
          onClose={onClose}
          onPickSingle={onPickSingle}
          onConfirmRange={onConfirmRange}
        />
      ) : null}
    </Sheet>
  );
}

function firstOfMonth(value: DateOnly): DateOnly {
  return `${value.slice(0, 7)}-01`;
}

/** Подпись вкладки диапазона: «Начало: 05.12.2026». */
function tabLabel(tab: RangeTab, from: DateOnly, to: DateOnly): string {
  const value = tab === 'from' ? from : to;
  return tab === 'from' ? `Начало: ${formatDateDots(value)}` : `Конец: ${formatDateDots(value)}`;
}

/** Первое число месяца с заменой года: «2025-12-01» из месяца 12 и года 2025. */
function monthFrom(month: number, year: number): DateOnly {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

function FinancePeriodSheetInner({
  kind,
  anchor,
  from,
  to,
  years,
  statYears,
  onClose,
  onPickSingle,
  onConfirmRange,
}: {
  kind: FinancePeriodKind;
  anchor: DateOnly;
  from: DateOnly;
  to: DateOnly;
  years: readonly string[];
  statYears: readonly string[];
  onClose: () => void;
  onPickSingle: (date: DateOnly) => void;
  onConfirmRange: (from: DateOnly, to: DateOnly) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const [tab, setTab] = useState<RangeTab>('from');
  const [draftFrom, setDraftFrom] = useState<DateOnly>(from);
  const [draftTo, setDraftTo] = useState<DateOnly>(to);
  const [month, setMonth] = useState<DateOnly>(() =>
    firstOfMonth(kind === 'custom' ? from || today() : anchor || today()),
  );
  const [monthYearOpen, setMonthYearOpen] = useState(false);

  const error = periodError(draftFrom, draftTo);
  const visibleMonth = Number(month.slice(5, 7));
  const visibleYear = Number(month.slice(0, 4));

  /* ── Подвид «Месяц» (single): сетка месяцев + годы, без точной даты ── */
  if (kind === 'month') {
    if (statYears.length === 0) return <NoStatistics onClose={onClose} />;
    return (
      <MonthYearPicker
        month={visibleMonth}
        year={visibleYear}
        years={statYears}
        onSelect={(pickedMonth, pickedYear) => {
          onPickSingle(monthFrom(pickedMonth, pickedYear));
          onClose();
        }}
      />
    );
  }

  /* ── Подвид «Год» (single): список годов статистики ── */
  if (kind === 'year') {
    if (years.length === 0) return <NoStatistics onClose={onClose} />;
    return (
      <MonthYearPicker
        month={1}
        year={visibleYear}
        years={years}
        showMonths={false}
        onSelect={(_, pickedYear) => {
          onPickSingle(`${String(pickedYear).padStart(4, '0')}-01-01`);
          onClose();
        }}
      />
    );
  }

  /* ── Под-режим выбора месяца+года в шапке календаря ── */
  if (monthYearOpen) {
    if (statYears.length === 0) return <NoStatistics onClose={onClose} />;
    return (
      <MonthYearPicker
        month={visibleMonth}
        year={visibleYear}
        years={statYears}
        onSelect={(pickedMonth, pickedYear) => {
          setMonth(monthFrom(pickedMonth, pickedYear));
          setMonthYearOpen(false);
        }}
      />
    );
  }

  /** Подсветка сетки по виду: день, неделя (пн–вс) или диапазон. */
  const week = weekRangeDateOnly(anchor);
  const highlight: MonthCalendarHighlight =
    kind === 'week'
      ? { kind: 'week', from: week.from, to: week.to }
      : kind === 'custom'
        ? { kind: 'range', from: draftFrom, to: draftTo }
        : { kind: 'day', date: anchor };

  /** Клик по дню: день/неделя выбирают опору и закрывают, диапазон пишет границу. */
  const pick = (date: DateOnly) => {
    if (kind === 'day') {
      onPickSingle(date);
      onClose();
      return;
    }
    if (kind === 'week') {
      onPickSingle(weekRangeDateOnly(date).from);
      onClose();
      return;
    }
    if (tab === 'from') {
      setDraftFrom(date);
      setTab('to');
    } else {
      setDraftTo(date);
    }
  };

  return (
    <>
      {kind === 'custom' ? (
        <View style={styles.tabs}>
          <Chip
            label={tabLabel('from', draftFrom, draftTo)}
            selected={tab === 'from'}
            accessibilityLabel={`Начало периода. ${tabLabel('from', draftFrom, draftTo)}`}
            accessibilityHint="Выберите день начала периода в календаре"
            onPress={() => setTab('from')}
          />
          <Chip
            label={tabLabel('to', draftFrom, draftTo)}
            selected={tab === 'to'}
            accessibilityLabel={`Конец периода. ${tabLabel('to', draftFrom, draftTo)}`}
            accessibilityHint="Выберите день конца периода в календаре"
            onPress={() => setTab('to')}
          />
        </View>
      ) : null}

      <MonthCalendar
        month={month}
        onMonthChange={setMonth}
        highlight={highlight}
        onPressDay={pick}
        onOpenMonthYear={() => setMonthYearOpen(true)}
      />

      {kind === 'custom' && error !== null ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}

      {kind === 'custom' ? (
        <View style={styles.footerRow}>
          <Button
            title="Сбросить"
            variant="secondary"
            style={styles.footerButton}
            disabled={draftFrom === from && draftTo === to}
            onPress={() => {
              setDraftFrom(from);
              setDraftTo(to);
              setTab('from');
            }}
          />
          <Button
            title="Готово"
            style={styles.footerButton}
            disabled={error !== null}
            onPress={() => {
              onConfirmRange(draftFrom, draftTo);
              onClose();
            }}
          />
        </View>
      ) : null}
    </>
  );
}

/** Пустое состояние: годы статистики не пришли — объясняем следующий шаг. */
function NoStatistics({ onClose }: { onClose: () => void }) {
  return (
    <EmptyState
      title="Пока нет статистики"
      description="Годы появятся, когда будут заказы или запланированные выдачи. Выберите другой период."
      actionTitle="Закрыть"
      onAction={onClose}
    />
  );
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](../../../ui/useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
    footerRow: { flexDirection: 'row', gap: spacing.sm },
    footerButton: { flex: 1 },
  });
