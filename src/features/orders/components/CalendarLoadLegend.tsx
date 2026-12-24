/**
 * Легенда загрузки календаря (правка №2 EDIT-7, §8 — развилка R1).
 *
 * Развилка решается по визуальному сравнению на телефоне в Expo Go. Легенда
 * живёт отдельным презентационным компонентом, а не разметкой на экране
 * календаря:
 *
 * - экран [`calendar-settings`](../../../app/calendar-settings.tsx) использует
 *   этот компонент в полном виде (`variant="full"`);
 * - экран календаря ([`CalendarMonth`](CalendarMonth.tsx)) показывает компактный
 *   `variant="compact"` под сеткой — точка [`LOAD_LEGEND_ON_CALENDAR`](#load_legend_on_calendar).
 *
 * **ПЕРЕСМОТР (правка №11, EDIT-16 §4.2 + визуальный гейт, Правило 8).**
 * Спецификация предлагала убрать легенду с экрана дня вместе с подсказкой
 * «Под датой…». Подсказка убрана (число заказов читается в ячейке), но на
 * визуальном гейте заказчик попросил ВЕРНУТЬ компактную легенду вниз
 * календаря при включённом дневном лимите. Она снова показывается под сеткой
 * через [`CalendarMonth`](CalendarMonth.tsx) (`showLoadLegend`), полный вариант
 * остаётся в настройках календаря.
 *
 * Метки и цвета объявлены здесь и экспортируются, чтобы примеры-ячейки в
 * настройках и подписи загрузки в сетке брали ровно те же токены, а не вторую
 * копию значений.
 *
 * **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 3, [plans/EDIT-7-R1-LEGEND.md](../../../../plans/EDIT-7-R1-LEGEND.md)).**
 * Прежнее решение «легенда строится из всех ключей `CALENDAR_LOAD_LABELS`»
 * уточнено, но не удалено: набор подсказок легенды теперь задаёт отдельный
 * [`LEGEND_LOAD_CATEGORIES`](#legend_load_categories) — ровно три категории
 * `available`/`full`/`overloaded`. Категория `empty` («нет заказов») из легенды
 * исключена: пустой день читается одним числом `0` под датой (A2), а не значком
 * `○` в легенде (A1). Домен `CALENDAR_LOAD_LABELS` при этом НЕ меняется —
 * `empty` и подпись «Нет заказов» остаются для заголовка карточки дня и
 * a11y-подписи ячейки (§2 п. 2 ревизии). Оба варианта R1 (показ в настройках и
 * компактно под сеткой) сохранены: переключение по-прежнему одно значение
 * [`LOAD_LEGEND_ON_CALENDAR`](#load_legend_on_calendar).
 */

import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import {
  CALENDAR_LOAD_LABELS,
  type CalendarDayLoad,
  type CalendarLoadCategory,
} from '@/features/orders/calendar';
import type { Palette } from '@/domain/theme';
import { fontSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/** Символьные метки категорий загрузки: компактнее слов в узкой ячейке. */
export const LOAD_MARKS: Record<CalendarLoadCategory, string> = {
  empty: '○',
  available: '•',
  full: '◆',
  overloaded: '!',
};

/**
 * Категории, которые показывает ЛЕГЕНДА (A1, РЕВИЗИЯ 3).
 *
 * Категория `empty` («нет заказов») исключена сознательно: пустой день
 * передаётся в календаре только одним числом `0` под датой без значка
 * (A2), а не отдельной подсказкой легенды. Поэтому в легенде ровно три
 * строки — «Есть место», «Плотно», «Перегруз». Домен при этом сохраняет
 * `empty` и подпись «Нет заказов»: они нужны заголовку карточки дня и
 * a11y-подписи ячейки (§2 п. 2 ревизии), поэтому набор задаётся здесь,
 * а не удалением ключа из `CALENDAR_LOAD_LABELS`.
 *
 * Порядок категорий — как в домене (`available → full → overloaded`), чтобы
 * подписи не дублировались: текст берётся из `CALENDAR_LOAD_LABELS[category]`.
 * [`LOAD_MARKS`](#load_marks) обязан оставаться полным `Record`, поэтому
 * значение `empty` в нём сохраняется — оно просто не попадает в легенду.
 */
export const LEGEND_LOAD_CATEGORIES: readonly CalendarLoadCategory[] = [
  'available',
  'full',
  'overloaded',
];

/**
 * Мягкие фоновые тона категорий загрузки. Не пересекаются с выходными.
 *
 * ПЕРЕСМОТР (правка №3, EDIT-8 §5.2). Прежний статический `LOAD_COLORS`
 * брал цвета из статической палитры и «замерзал» на светлой теме. Теперь
 * цвета строятся из runtime-палитры: функция принимает `palette`
 * текущей темы, поэтому ячейки календаря и легенда остаются темизированными.
 */
export function loadColors(palette: Palette): Record<CalendarLoadCategory, string> {
  return {
    empty: palette.surfaceMuted,
    available: palette.successSoft,
    full: palette.warningSoft,
    overloaded: palette.dangerSoft,
  };
}

/**
 * ТОЧКА РАЗВИЛКИ R1 (§8 `plans/EDIT-7-CALENDAR-SETTINGS.md`).
 *
 * `true` — компактная легенда показывается под сеткой календаря (внизу, при
 * включённом дневном лимите); `false` — легенда только в настройках.
 *
 * **ПЕРЕСМОТР (правка №11, EDIT-16 §4.2 + визуальный гейт, Правило 8).**
 * Спецификация предлагала убрать легенду с экрана дня; на визуальном гейте
 * заказчик попросил вернуть её вниз календаря. Подсказка «Под датой…» осталась
 * удалённой — легенда показывает расшифровку загрузки без текстовой подписи.
 * Значение передаётся в [`CalendarMonth`](CalendarMonth.tsx) через проп
 * `showLoadLegend`.
 */
export const LOAD_LEGEND_ON_CALENDAR = true;

export type CalendarLoadLegendVariant = 'full' | 'compact';

export interface CalendarLoadLegendProps {
  /**
   * `full` — вариант 1 в настройках календаря: расшифровка метки словами.
   * `compact` — вариант 2 под сеткой: только метка и короткая подпись, чтобы
   * нижняя часть карточки календаря оставалась компактной.
   */
  variant?: CalendarLoadLegendVariant;
  style?: ViewStyle;
}

/**
 * Число заказов, подписанное под датой в сетке календаря.
 *
 * **ПЕРЕСМОТРЕНО (РЕВИЗИЯ 3, требование A2).** Раньше пустой день при
 * включённом лимите давал `○ 0`: значок категории `empty` дублировал ноль и
 * вводил в заблуждение. Теперь при `count === 0` возвращается ровно `'0'` —
 * без значка категории, одинаково и при включённом лимите
 * (`category === 'empty'`), и при выключенном (`category === null`).
 * Для `count > 0` правило прежнее: при включённом лимите — `метка число`,
 * при выключенном — только число.
 *
 * Функция живёт рядом с [`LOAD_MARKS`](#load_marks) и экспортируется, чтобы
 * сетка календаря и юнит-тесты использовали одно правило — без тест-рендера.
 */
export function formatDayCount(load: CalendarDayLoad | undefined): string {
  if (load === undefined) return '…';
  if (load.count === 0) return '0';
  return load.category === null ? `${load.count}` : `${LOAD_MARKS[load.category]} ${load.count}`;
}

/** Цветной образец метки загрузки — общий для легенды и примеров в настройках. */
export function CalendarLoadSwatch({ category }: { category: CalendarLoadCategory }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): цвета — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  return (
    <View style={[styles.swatch, { backgroundColor: loadColors(theme.palette)[category] }]}>
      <Text style={styles.mark} accessible={false} aria-hidden importantForAccessibility="no">
        {LOAD_MARKS[category]}
      </Text>
    </View>
  );
}

/**
 * Читаемая расшифровка категорий загрузки. Порядок и состав подсказок —
 * из [`LEGEND_LOAD_CATEGORIES`](#legend_load_categories): ровно три категории
 * «Есть место», «Плотно», «Перегруз», без `empty` (A1, РЕВИЗИЯ 3). Текст
 * подписи берётся из домена `CALENDAR_LOAD_LABELS`, чтобы формулировки не
 * дублировались.
 */
export function CalendarLoadLegend({ variant = 'compact', style }: CalendarLoadLegendProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  return (
    <View
      style={[styles.legend, variant === 'full' ? styles.legendFull : styles.legendCompact, style]}
      accessibilityRole="summary"
    >
      {LEGEND_LOAD_CATEGORIES.map((category) => (
        <View key={category} style={styles.item}>
          <CalendarLoadSwatch category={category} />
          <Text style={[styles.text, variant === 'full' && styles.textFull]}>
            {variant === 'full'
              ? `${LOAD_MARKS[category]} — ${CALENDAR_LOAD_LABELS[category]}`
              : CALENDAR_LOAD_LABELS[category]}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    legend: { flexDirection: 'row', gap: spacing.md },
    /**
     * Полный вариант (настройки календаря): широкая карточка, подсказки могут
     * переноситься на вторую строку — это допустимо.
     */
    legendFull: { flexWrap: 'wrap', gap: spacing.lg },
    /**
     * Компактный вариант (под сеткой календаря): A3, РЕВИЗИЯ 3 — легенда должна
     * укладываться ровно в одну строку. После сокращения до трёх подсказок (A1)
     * и отказа от запрета переноса она помещается целиком; `nowrap` гарантирует
     * одна строку даже при крупном системном шрифте.
     */
    legendCompact: { flexWrap: 'nowrap' },
    item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    text: { color: theme.palette.cocoa700, fontSize: fontSize.small, flexShrink: 1 },
    textFull: { color: theme.palette.cocoa900, fontSize: fontSize.body },
    swatch: {
      minWidth: spacing.lg,
      minHeight: spacing.lg,
      paddingHorizontal: spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.palette.borderStrong,
    },
    mark: { color: theme.palette.cocoa700, fontSize: fontSize.caption },
  });
