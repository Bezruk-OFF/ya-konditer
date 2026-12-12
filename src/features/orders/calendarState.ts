import { create } from 'zustand';

import { calendarWeekIndexOf, stepCalendarWeek } from '@/features/orders/calendar';
import { startOfMonthDateOnly, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

/** Вид календаря: обычная сетка месяца или раскрытая одна неделя. */
export type CalendarViewMode = 'month' | 'week';

interface CalendarState {
  month: DateOnly;
  selectedDate: DateOnly;
  /** Текущий вид: месяц или раскрытая неделя. */
  viewMode: CalendarViewMode;
  /** Индекс недели в сетке месяца — только для вида недели. */
  weekIndex: number;
  selectDate: (date: DateOnly) => void;
  changeMonth: (month: DateOnly) => void;
  /** Атомарно устанавливает дату и её месяц, сохраняя выбранный день. */
  setDate: (date: DateOnly) => void;
  /** Раскрывает неделю: указанного дня либо выбранного. */
  expandWeek: (date?: DateOnly) => void;
  /** Возвращает к виду месяца, не меняя выбранную дату. */
  collapseToMonth: () => void;
  /** Переходит к предыдущей/следующей неделе с переходом через границу месяца. */
  shiftWeek: (direction: -1 | 1) => void;
}

/** Состояние вкладки переживает возврат с карточки. Заказы остаются в общем кэше. */
export const useCalendarState = create<CalendarState>((set) => {
  const day = today();
  return {
    month: startOfMonthDateOnly(day),
    selectedDate: day,
    viewMode: 'month',
    weekIndex: 0,
    selectDate: (selectedDate) =>
      set((state) =>
        startOfMonthDateOnly(selectedDate) === state.month ? { selectedDate } : state,
      ),
    changeMonth: (month) => {
      const first = startOfMonthDateOnly(month);
      set({ month: first, selectedDate: first, viewMode: 'month', weekIndex: 0 });
    },
    setDate: (date) => {
      const first = startOfMonthDateOnly(date);
      set((state) => ({
        month: first,
        selectedDate: date,
        weekIndex: state.viewMode === 'week' ? calendarWeekIndexOf(first, date) : state.weekIndex,
      }));
    },
    expandWeek: (date) =>
      set((state) => ({
        viewMode: 'week',
        // Раскрытие недели не подменяет выбранный день: список дня остаётся тем же.
        weekIndex: calendarWeekIndexOf(state.month, date ?? state.selectedDate),
      })),
    collapseToMonth: () => set({ viewMode: 'month' }),
    shiftWeek: (direction) =>
      set((state) => {
        const position = stepCalendarWeek(state.month, state.weekIndex, direction);
        return {
          viewMode: 'week',
          month: position.month,
          weekIndex: position.weekIndex,
          selectedDate: position.selectedDate,
        };
      }),
  };
});
