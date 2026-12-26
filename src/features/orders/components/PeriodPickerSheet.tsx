/**
 * Выбор периода одной кнопкой: календарь с двумя вкладками «Начало»/«Конец».
 *
 * ПЕРЕСМОТР (правка №12, EDIT-17 §2/§3 — визуальный гейт). Правка приняла
 * вариант A (два поля дат в строке). На приёмке заказчик попросил заменить их
 * **одной кнопкой «Период»**, раскрывающей календарь с вкладками начала и
 * конца. Форма подачи изменена, модель остаётся прежней: вкладки пишут те же
 * `dueFrom`/`dueTo`, а согласованность границ по-прежнему проверяет единственный
 * [`periodError`](../../orders/ordersList.ts:140) — второй модели периода нет.
 *
 * ПЕРЕСМОТР (правка №38, EDIT-38 §2 п. 8 / §4.4). Подача календаря переведена
 * на общий [`MonthCalendar`](MonthCalendar.tsx:1): фиксированная высота (всегда
 * шесть недель) + выбор месяца/года по клику на «Месяц Год» в шапке. Годы
 * ограничены `statYears`, если переданы; иначе — прежний диапазон
 * [`buildCalendarYearRange`](../../orders/calendar.ts:435). Вкладки, `periodError`,
 * `onConfirm` и модель фильтров НЕ меняются.
 *
 * Внутренний черновик — локальное состояние листа: он инициализируется из
 * текущих границ при каждом открытии (вложенный компонент пересоздаётся по
 * ключу), поэтому «отмена» закрытием не портит выбранный период.
 */

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MonthCalendar, type MonthCalendarHighlight } from './MonthCalendar';
import { MonthYearPicker } from './MonthYearPicker';
import {
  buildCalendarYearRange,
  buildDateFromWheel,
  dateOnlyToWheelParts,
  wheelToday,
} from '@/features/orders/calendar';
import { periodError } from '@/features/orders/ordersList';
import { formatDateDots, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { Sheet } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

type PeriodTab = 'from' | 'to';

export type PeriodPickerSheetProps = {
  visible: boolean;
  /** Нижняя граница периода или пусто: экран владеет источником истины. */
  from: DateOnly | '';
  /** Верхняя граница периода или пусто. */
  to: DateOnly | '';
  /**
   * Годы со статистикой для ограничения выбора года. Если не переданы или пусты —
   * используется прежний диапазон [`buildCalendarYearRange`](../../orders/calendar.ts:435).
   */
  statYears?: readonly string[];
  onClose: () => void;
  /** Возвращает выбранные границы: сохранение делает экран существующими сеттерами. */
  onConfirm: (from: DateOnly | '', to: DateOnly | '') => void;
};

export function PeriodPickerSheet({
  visible,
  from,
  to,
  statYears,
  onClose,
  onConfirm,
}: PeriodPickerSheetProps) {
  return (
    <Sheet visible={visible} title="Период" onClose={onClose}>
      {visible ? (
        <PeriodPickerSheetInner
          key={`${from}|${to}`}
          from={from}
          to={to}
          statYears={statYears}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </Sheet>
  );
}

/** Какая вкладка активна при открытии: сначала пустая граница. */
function initialTab(from: DateOnly | '', to: DateOnly | ''): PeriodTab {
  if (from === '') return 'from';
  if (to === '') return 'to';
  return 'from';
}

function firstOfMonth(value: DateOnly): DateOnly {
  return `${value.slice(0, 7)}-01`;
}

function tabLabel(tab: PeriodTab, from: DateOnly | '', to: DateOnly | ''): string {
  if (tab === 'from') {
    return from === '' ? 'Начало' : `Начало: ${formatDateDots(from)}`;
  }
  return to === '' ? 'Конец' : `Конец: ${formatDateDots(to)}`;
}

/** Годы для выбора: годы статистики, иначе прежний диапазон «текущий −5 … +2». */
function yearOptions(statYears: readonly string[] | undefined): string[] {
  if (statYears !== undefined && statYears.length > 0) return [...statYears];
  return buildCalendarYearRange(Number(wheelToday().slice(0, 4))).map(String);
}

function PeriodPickerSheetInner({
  from,
  to,
  statYears,
  onClose,
  onConfirm,
}: {
  from: DateOnly | '';
  to: DateOnly | '';
  statYears?: readonly string[];
  onClose: () => void;
  onConfirm: (from: DateOnly | '', to: DateOnly | '') => void;
}) {
  const styles = useThemedStyles(createStyles);
  const [tab, setTab] = useState<PeriodTab>(() => initialTab(from, to));
  const [draftFrom, setDraftFrom] = useState<DateOnly | ''>(from);
  const [draftTo, setDraftTo] = useState<DateOnly | ''>(to);
  const [month, setMonth] = useState<DateOnly>(() => firstOfMonth(from || to || today()));
  const [monthYearOpen, setMonthYearOpen] = useState(false);

  const error = periodError(draftFrom, draftTo);
  const activeValue = tab === 'from' ? draftFrom : draftTo;
  const years = yearOptions(statYears);
  const visibleMonth = Number(month.slice(5, 7));
  const visibleYear = Number(month.slice(0, 4));

  /** Клик по «Месяц Год» в шапке: выбор месяца+года сохраняет день опоры. */
  if (monthYearOpen) {
    const reference = (activeValue || month) as DateOnly;
    const parts = dateOnlyToWheelParts(reference);
    return (
      <MonthYearPicker
        month={visibleMonth}
        year={visibleYear}
        years={years}
        onSelect={(pickedMonth, pickedYear) => {
          // День сохраняется тем же хелпером, что и `WheelDatePicker`: меняются
          // только месяц и год (високосный февраль ограничивает день).
          const next = buildDateFromWheel(pickedYear, pickedMonth, parts?.day ?? 1);
          if (next !== '') setMonth(firstOfMonth(next));
          setMonthYearOpen(false);
        }}
      />
    );
  }

  // До выбора второй границы подсвечиваем только опору: пустого «обратного»
  // диапазона нет. Опора — активная граница, иначе первое число видимого месяца.
  const anchorDay = activeValue === '' ? month : activeValue;
  const highlight: MonthCalendarHighlight = {
    kind: 'range',
    from: draftFrom === '' ? anchorDay : draftFrom,
    to: draftTo === '' ? (draftFrom === '' ? anchorDay : draftFrom) : draftTo,
  };

  /** Выбор дня пишет активную границу; после «Начала» удобно сразу задать «Конец». */
  const pick = (date: DateOnly) => {
    if (tab === 'from') {
      setDraftFrom(date);
      if (draftTo === '') setTab('to');
    } else {
      setDraftTo(date);
    }
  };

  return (
    <>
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

      <MonthCalendar
        month={month}
        onMonthChange={setMonth}
        highlight={highlight}
        onPressDay={pick}
        onOpenMonthYear={() => setMonthYearOpen(true)}
      />

      {error !== null ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}

      <View style={styles.footerRow}>
        <Button
          title="Сбросить"
          variant="secondary"
          style={styles.footerButton}
          onPress={() => {
            onConfirm('', '');
            onClose();
          }}
        />
        <Button
          title="Готово"
          style={styles.footerButton}
          onPress={() => {
            onConfirm(draftFrom, draftTo);
            onClose();
          }}
        />
      </View>
    </>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
    footerRow: { flexDirection: 'row', gap: spacing.sm },
    footerButton: { flex: 1 },
  });
