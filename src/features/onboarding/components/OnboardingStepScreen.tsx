import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/ui/Button';
import { fontSize, hitSlopSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ONBOARDING_STEPS, isLastOnboardingStep, nextOnboardingStep } from '../steps';
import type { OnboardingStepKey } from '../steps';
import { useOnboarding } from '../useOnboarding';

/**
 * Экран одного шага онбординга (этап 6, §10.2).
 *
 * Тонкий рендер модели шагов: заголовок, ведущая строка и короткие пункты
 * приходят из [`ONBOARDING_STEPS`](../steps.ts:27), а решение «показывать ли»
 * и завершение — из [`useOnboarding()`](../useOnboarding.ts:30). Три шага —
 * три статических экрана маршрута `src/app/onboarding/`: `index` (заказы),
 * `money`, `cost`.
 *
 * Иллюстраций-ассетов нет (допущение A8): «картинка» — заглушка из токенов
 * темы (карамельный квадрат) и иконка `@expo/vector-icons`. Кнопки не ниже
 * 44 pt, индикатор шага дублируется текстом — состояние читается не только
 * цветом (§9.4).
 */

/** Название иконки Ionicons: тип выведен из компонента, опечатка не пройдёт. */
type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** Иконка-заглушка каждого шага. Ассеты не добавляются (A8). */
const STEP_ICONS: Record<OnboardingStepKey, IoniconName> = {
  orders: 'calendar-outline',
  money: 'wallet-outline',
  cost: 'pricetags-outline',
};

/** Маршрут шага: первый (заказы) живёт на `/onboarding`, остальные — по ключу. */
function routeForStep(key: OnboardingStepKey): '/onboarding' | `/onboarding/${string}` {
  return key === 'orders' ? '/onboarding' : `/onboarding/${key}`;
}

/** Экран шага онбординга; монтируется маршрутом `src/app/onboarding/*`. */
export function OnboardingStepScreen({ stepKey }: { stepKey: OnboardingStepKey }) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвета иконок — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { complete } = useOnboarding();
  const [busy, setBusy] = useState(false);

  const index = Math.max(
    0,
    ONBOARDING_STEPS.findIndex((step) => step.key === stepKey),
  );
  const step = ONBOARDING_STEPS[index];
  // Модель статична, но `noUncheckedIndexedAccess` требует явной проверки:
  // несуществующий шаг не должен уронить экран.
  if (step === undefined) return null;
  const last = isLastOnboardingStep(index);
  const total = ONBOARDING_STEPS.length;

  /** Завершает онбординг и уводит в таб-бар. Ошибка записи не блокирует выход. */
  const finish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await complete();
    } catch {
      // Онбординг — подсказка, а не данные: сбой записи не должен запирать
      // кондитера внутри. На следующем старте объяснение покажется снова.
    } finally {
      router.replace('/');
    }
  };

  const goNext = () => {
    if (last) {
      void finish();
      return;
    }
    const nextStep = ONBOARDING_STEPS[nextOnboardingStep(index)];
    if (nextStep === undefined) {
      void finish();
      return;
    }
    router.push(routeForStep(nextStep.key));
  };

  const goBack = () => {
    if (index === 0) return;
    router.back();
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text
            accessibilityLiveRegion="polite"
            accessibilityLabel={`Шаг ${index + 1} из ${total}`}
            style={styles.stepLabel}
          >
            Шаг {index + 1} из {total}
          </Text>
          <Button
            title="Пропустить"
            variant="ghost"
            onPress={() => void finish()}
            disabled={busy}
          />
        </View>

        <View style={styles.illustration} accessible={false}>
          <Ionicons name={STEP_ICONS[step.key]} size={64} color={theme.palette.caramel} />
        </View>

        <Text accessibilityRole="header" style={styles.title}>
          {step.title}
        </Text>
        <Text style={styles.description}>{step.description}</Text>

        <View style={styles.points}>
          {step.points.map((point) => (
            <View key={point} style={styles.pointRow}>
              <Ionicons
                name="ellipse"
                size={8}
                color={theme.palette.cocoa300}
                style={styles.pointDot}
              />
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </View>

        <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no">
          {ONBOARDING_STEPS.map((item, dotIndex) => (
            <View key={item.key} style={[styles.dot, dotIndex === index && styles.dotActive]} />
          ))}
        </View>

        <View style={styles.actions}>
          {index > 0 ? (
            <Button title="Назад" variant="secondary" onPress={goBack} disabled={busy} fullWidth />
          ) : null}
          <Button title={last ? 'Начать' : 'Далее'} onPress={goNext} loading={busy} fullWidth />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    content: {
      flexGrow: 1,
      width: '100%',
      maxWidth: 720,
      alignSelf: 'center',
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: hitSlopSize,
    },
    stepLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.textMuted },
    illustration: {
      marginTop: spacing.xl,
      alignSelf: 'center',
      width: 128,
      height: 128,
      borderRadius: radius.lg,
      backgroundColor: theme.palette.caramelSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: fontSize.display,
      fontWeight: '700',
      color: theme.palette.cocoa900,
      marginTop: spacing.lg,
    },
    description: { fontSize: fontSize.subtitle, color: theme.palette.cocoa700, lineHeight: 26 },
    points: { gap: spacing.md, marginTop: spacing.sm },
    pointRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    pointDot: { marginTop: 7 },
    pointText: { flex: 1, fontSize: fontSize.body, color: theme.palette.cocoa900, lineHeight: 22 },
    progress: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.sm,
      marginTop: spacing.xl,
    },
    dot: {
      width: spacing.sm,
      height: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: theme.palette.borderStrong,
    },
    dotActive: { backgroundColor: theme.palette.caramel },
    actions: { gap: spacing.sm, marginTop: 'auto', paddingTop: spacing.xl },
  });
