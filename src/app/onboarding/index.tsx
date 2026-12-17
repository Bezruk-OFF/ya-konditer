import { OnboardingStepScreen } from '@/features/onboarding/components/OnboardingStepScreen';

/**
 * Экран онбординга 1 из 3 — «Заказы и сроки» (этап 6, §10.2).
 *
 * Маршрут `/onboarding` — первый шаг: короткий текст живёт в модели
 * [`ONBOARDING_STEPS`](../../features/onboarding/steps.ts:27), экран лишь рисует
 * его. Навигация вперёд/назад и завершение — в общем компоненте шага.
 */
export default function OnboardingOrdersScreen() {
  return <OnboardingStepScreen stepKey="orders" />;
}
