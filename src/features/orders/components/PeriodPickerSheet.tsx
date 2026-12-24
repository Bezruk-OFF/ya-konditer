import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { buildCalendarWeeks, shiftCalendarMonth } from '@/features/orders/calendar';
import { periodError } from '@/features/orders/ordersList';
import { formatDateDots, formatMonthTitle, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { Sheet } from '@/ui/Sheet';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
import type { ThemeValue } from '@/ui/ThemeProvider';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

type PeriodTab = 'from' | 'to';

export type PeriodPickerSheetProps = {
  visible: boolean;
  /** Нижняя граница периода или пусто: экран владеет источником истины. */
  from: DateOnly | '';
  /** Верхняя граница периода или пусто. */
  to: DateOnly | '';
  onClose: () => void;
  /** Возвращает выбранные границы: сохранение делает экран существующими сеттерами. */
  onConfirm: (from: DateOnly | '', to: DateOnly | '') => void;
};

/**
 * Выбор периода одной кнопкой: календарь с двумя вкладками «Начало»/«Конец».
 *
 * ПЕРЕСМОТР (правка №12, EDIT-17 §2/§3 — визуальный гейт, Правило 8). Правка
 * приняла вариант A (два поля дат в строке). На приёмке заказчик попросил
 * заменить их **одной кнопкой «Период»**, раскрывающей календарь с вкладками
 * начала и конца. Форма подачи изменена, модель остаётся прежней: вкладки
 * пишут те же `dueFrom`/`dueTo`, а согласованность границ по-прежнему проверяет
 * единственный [`periodError`](../../orders/ordersList.ts:134) — второй модели
 * периода не заводится.
 *
 * Внутренний черновик — локальное состояние листа: он инициализируется из
 * текущих границ при каждом открытии (вложенный компонент пересоздаётся по
 * ключу), поэтому «отмена» закрытием не портит выбранный период.
 *
 * Сетка переиспользует доменные примитивы календаря
 * ([`buildCalendarWeeks`](../../orders/calendar.ts:68), [`shiftCalendarMonth`](../../orders/calendar.ts:88)),
 * то есть второй календарь не рисуется.
 */
export function PeriodPickerSheet({
  visible,
  from,
  to,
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

function PeriodPickerSheetInner({
  from,
  to,
  onClose,
  onConfirm,
}: {
  from: DateOnly | '';
  to: DateOnly | '';
  onClose: () => void;
  onConfirm: (from: DateOnly | '', to: DateOnly | '') => void;
}) {
  const styles = useThemedStyles(createStyles);
  const [tab, setTab] = useState<PeriodTab>(() => initialTab(from, to));
  const [draftFrom, setDraftFrom] = useState<DateOnly | ''>(from);
  const [draftTo, setDraftTo] = useState<DateOnly | ''>(to);
  const [month, setMonth] = useState<DateOnly>(() => firstOfMonth(from || to || today()));

  const weeks = buildCalendarWeeks(month);
  const error = periodError(draftFrom, draftTo);
  const activeValue = tab === 'from' ? draftFrom : draftTo;
  const rangeVisible = draftFrom !== '' && draftTo !== '' && draftFrom <= draftTo;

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

      <View style={styles.monthRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Предыдущий месяц"
          hitSlop={hitSlopSize / 4}
          onPress={() => setMonth(shiftCalendarMonth(month, -1))}
          style={({ pressed }) => [styles.monthNav, pressed && styles.pressed]}
        >
          <Text style={styles.monthNavGlyph}>‹</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.monthTitle}>
          {formatMonthTitle(month)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Следующий месяц"
          hitSlop={hitSlopSize / 4}
          onPress={() => setMonth(shiftCalendarMonth(month, 1))}
          style={({ pressed }) => [styles.monthNav, pressed && styles.pressed]}
        >
          <Text style={styles.monthNavGlyph}>›</Text>
        </Pressable>
      </View>

      <View style={styles.week}>
        {WEEKDAYS.map((weekday) => (
          <Text key={weekday} style={styles.weekday} maxFontSizeMultiplier={1.3}>
            {weekday}
          </Text>
        ))}
      </View>

      {weeks.map((week) => (
        <View key={week[0]?.date} style={styles.week}>
          {week.map(({ date, isCurrentMonth }) => {
            const selected = date === activeValue;
            const inRange = rangeVisible && date >= draftFrom && date <= draftTo;
            if (!isCurrentMonth) {
              return (
                <View key={date} style={styles.day} accessible={false} aria-hidden>
                  <Text style={[styles.dayNumber, styles.dayNeighbor]}>{Number(date.slice(-2))}</Text>
                </View>
              );
            }
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${formatDateDots(date)}`}
                onPress={() => pick(date)}
                style={({ pressed }) => [
                  styles.day,
                  inRange && styles.dayInRange,
                  selected && styles.daySelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.dayNumber, selected && styles.dayNumberSelected]}>
                  {Number(date.slice(-2))}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}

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
    monthRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    monthNav: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
    monthNavGlyph: { fontSize: fontSize.title, color: theme.palette.cocoa500, fontWeight: '600' },
    monthTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    week: { flexDirection: 'row', gap: spacing.xs },
    weekday: {
      flex: 1,
      textAlign: 'center',
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
    },
    day: {
      flex: 1,
      minHeight: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    dayInRange: { backgroundColor: theme.palette.surfaceMuted },
    daySelected: {
      backgroundColor: theme.palette.caramelSoft,
      borderWidth: 1,
      borderColor: theme.palette.caramel,
    },
    dayNumber: { fontSize: fontSize.body, color: theme.palette.cocoa900 },
    dayNumberSelected: { fontWeight: '700' },
    dayNeighbor: { color: theme.palette.borderStrong },
    pressed: { opacity: 0.75 },
    error: { color: theme.palette.danger, fontSize: fontSize.small },
    footerRow: { flexDirection: 'row', gap: spacing.sm },
    footerButton: { flex: 1 },
  });
