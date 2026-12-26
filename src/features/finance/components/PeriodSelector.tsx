/**
 * Выбор периода на экране «Финансы» (этап 5, фаза 5.4, §7.2; правка №3 EDIT-32,
 * пересмотр подачи — EDIT-38 §4.1).
 *
 * Компонент презентационный: он сообщает о выборе варианта и опоры, а
 * нормализацию периода делает домен [`normalizePeriod()`](../../../domain/finance.ts:123).
 *
 * ПЕРЕСМОТР (правка №38, EDIT-38 §2 п. 7). Чип произвольного периода переименован
 * в «Произвольный период» ([`FINANCE_PERIOD_OPTIONS`](../financeView.ts:70)).
 * Строка актуального периода — ОДНА строка со стрелками `‹ ›` по бокам: подпись
 * идёт по виду ([`periodRangeLabel(period, kind)`](../financeView.ts:1)) и при
 * нехватке места сокращается (`numberOfLines={1}`), полное значение остаётся в
 * `accessibilityLabel`. Годы статистики пробрасываются в лист (`years`).
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { FinancePeriod, FinancePeriodKind } from '@/domain/finance';
import type { DateOnly } from '@/lib/dates';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import {
  FINANCE_PERIOD_OPTIONS,
  periodOptionLabel,
  periodRangeLabel,
  shiftPeriodAnchor,
} from '../financeView';
import { FinancePeriodSheet } from './FinancePeriodSheet';

/** Подпись стрелки листания для читалки экрана. */
function shiftLabel(kind: FinancePeriodKind, direction: -1 | 1): string {
  if (kind === 'week') return direction === -1 ? 'Предыдущая неделя' : 'Следующая неделя';
  if (kind === 'month') return direction === -1 ? 'Предыдущий месяц' : 'Следующий месяц';
  return direction === -1 ? 'Предыдущий год' : 'Следующий год';
}

export type PeriodSelectorProps = {
  /** Выбранный вариант периода. */
  kind: FinancePeriodKind;
  /** Нормализованные доменом границы периода. */
  period: FinancePeriod;
  /** Выбранный день-опора для day/week/month/year (по нему считаются границы). */
  anchor: DateOnly;
  /** Годы со статистикой (из ряда «Мои доходы») для листа выбора. */
  years: readonly string[];
  busy?: boolean;
  onSelectKind: (kind: FinancePeriodKind) => void;
  onSelectAnchor: (date: DateOnly) => void;
  /** Правка границ произвольного диапазона (из листа). */
  onSelectFrom: (date: DateOnly) => void;
  onSelectTo: (date: DateOnly) => void;
};

export function PeriodSelector({
  kind,
  period,
  anchor,
  years,
  busy = false,
  onSelectKind,
  onSelectAnchor,
  onSelectFrom,
  onSelectTo,
}: PeriodSelectorProps) {
  const styles = useThemedStyles(createStyles);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Стрелки листания — только у недели/месяца/года: день меняет календарь,
  // диапазон — вкладки в листе.
  const canShift = kind === 'week' || kind === 'month' || kind === 'year';
  const label = periodRangeLabel(period, kind);

  const shift = (direction: -1 | 1) => {
    if (!canShift || busy) return;
    onSelectAnchor(shiftPeriodAnchor(anchor, kind, direction));
  };

  return (
    <Card>
      <Text style={styles.title}>Выбрать период</Text>

      <View style={styles.chips}>
        {FINANCE_PERIOD_OPTIONS.map((option) => (
          <Chip
            key={option.kind}
            label={option.label}
            selected={kind === option.kind}
            accessibilityLabel={`Период: ${periodOptionLabel(option.kind)}`}
            accessibilityHint={option.hint}
            onPress={() => onSelectKind(option.kind)}
          />
        ))}
      </View>

      <View style={styles.rangeRow}>
        {canShift ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shiftLabel(kind, -1)}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            hitSlop={hitSlopSize / 4}
            onPress={() => shift(-1)}
            style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
          >
            <Text style={styles.navGlyph}>‹</Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Период: ${label}. Изменить`}
          accessibilityHint="Открывает календарь выбора периода"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => setSheetOpen(true)}
          style={({ pressed }) => [styles.rangeButton, pressed && styles.pressed]}
        >
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.range}>
            {label}
          </Text>
        </Pressable>

        {canShift ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shiftLabel(kind, 1)}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            hitSlop={hitSlopSize / 4}
            onPress={() => shift(1)}
            style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
          >
            <Text style={styles.navGlyph}>›</Text>
          </Pressable>
        ) : null}
      </View>

      <FinancePeriodSheet
        visible={sheetOpen}
        kind={kind}
        anchor={anchor}
        from={period.from}
        to={period.to}
        years={years}
        statYears={years}
        onClose={() => setSheetOpen(false)}
        onPickSingle={onSelectAnchor}
        onConfirmRange={(from, to) => {
          onSelectFrom(from);
          onSelectTo(to);
        }}
      />
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    title: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    rangeRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    navButton: {
      minHeight: hitSlopSize,
      minWidth: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navGlyph: { fontSize: fontSize.title, color: theme.palette.cocoa500, fontWeight: '600' },
    rangeButton: {
      // Текст по центру между фиксированными стрелками: `alignItems` + flex:1
      // дают одинаковые отступы до `‹` и `›`, а `numberOfLines` удерживает
      // подпись (самый длинный формат — неделя) в пределах строки.
      flex: 1,
      minHeight: hitSlopSize,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      borderRadius: radius.sm,
    },
    range: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa900,
      textAlign: 'center',
    },
    pressed: { opacity: 0.75 },
  });
