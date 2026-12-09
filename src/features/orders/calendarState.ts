import { create } from 'zustand';

import { startOfMonthDateOnly, today } from '@/lib/dates';
import type { DateOnly } from '@/lib/dates';

interface CalendarState {
  month: DateOnly;
  selectedDate: DateOnly;
  selectDate: (date: DateOnly) => void;
  changeMonth: (month: DateOnly) => void;
  /** Атомарно устанавливает дату и её месяц, сохраняя выбранный день. */
  setDate: (date: DateOnly) => void;
}

/** Состояние вкладки переживает возврат с карточки. Заказы остаются в общем кэше. */
export const useCalendarState = create<CalendarState>((set) => {
  const day = today();
  return {
    month: startOfMonthDateOnly(day),
    selectedDate: day,
    selectDate: (selectedDate) =>
      set((state) =>
        startOfMonthDateOnly(selectedDate) === state.month ? { selectedDate } : state,
      ),
    changeMonth: (month) => {
      const first = startOfMonthDateOnly(month);
      set({ month: first, selectedDate: first });
    },
    setDate: (date) => {
      const first = startOfMonthDateOnly(date);
      set({ month: first, selectedDate: date });
    },
  };
});
