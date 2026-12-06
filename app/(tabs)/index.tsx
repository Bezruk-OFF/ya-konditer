import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DatabaseStatusCard } from '@/ui/DatabaseStatusCard';
import { describeDueDate, today } from '@/lib/dates';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, palette, spacing } from '@/ui/theme';

/**
 * Экран «Сегодня» — точка входа в приложение.
 *
 * Пока показывает дату и структуру сводки: реальные данные появятся на этапе 2.
 * Но уже сейчас экран задаёт главный принцип — кондитер сразу видит, что нужно
 * делать, а суммы выводятся через MoneyText, то есть всегда приходят из домена
 * в копейках.
 *
 * Внизу — карточка состояния базы. Она нужна на время разработки: база данных
 * не видна в интерфейсе, и без неё невозможно отличить «ещё не реализовано»
 * от «не работает». Карточка исчезнет, когда на экране появятся реальные заказы.
 */
export default function TodayScreen() {
  const currentDate = today();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Сегодня</Text>
        <Text style={styles.date}>{describeDueDate(currentDate, currentDate)}</Text>

        <Card muted style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Доход за месяц</Text>
          <MoneyText value={0} size="display" />
          <Text style={styles.summaryHint}>
            Выручка, себестоимость и прибыль появятся здесь, когда будут готовы заказы и оплаты.
          </Text>
        </Card>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Просрочено</Text>
          <Card>
            <Text style={styles.placeholder}>Заказов с прошедшим сроком нет. Хорошая неделя.</Text>
          </Card>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>На сегодня</Text>
          <Card>
            <Text style={styles.placeholder}>
              Заказов на сегодня нет. Добавьте первый, чтобы увидеть его здесь.
            </Text>
          </Card>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>На завтра</Text>
          <Card>
            <Text style={styles.placeholder}>Заказов на завтра нет.</Text>
          </Card>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Состояние базы данных</Text>
          <DatabaseStatusCard />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  title: {
    fontSize: fontSize.display,
    fontWeight: '700',
    color: palette.cocoa900,
  },
  date: {
    marginTop: spacing.xs,
    fontSize: fontSize.body,
    color: palette.textMuted,
  },
  summaryCard: {
    marginTop: spacing.lg,
  },
  summaryLabel: {
    fontSize: fontSize.small,
    color: palette.cocoa700,
    fontWeight: '600',
  },
  summaryHint: {
    marginTop: spacing.md,
    fontSize: fontSize.caption,
    lineHeight: 18,
    color: palette.textMuted,
  },
  section: {
    marginTop: spacing.xl,
  },
  sectionTitle: {
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    color: palette.cocoa900,
    marginBottom: spacing.md,
  },
  placeholder: {
    fontSize: fontSize.body,
    lineHeight: 22,
    color: palette.textMuted,
  },
});
