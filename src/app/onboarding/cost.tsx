import { OnboardingStepScreen } from '@/features/onboarding/components/OnboardingStepScreen';

/**
 * Экран онбординга 3 из 3 — «Себестоимость и маржа» (этап 6, §10.2).
 *
 * Последний шаг: на нём кнопка «Начать» завершает показ (`onboarding_completed`).
 * Текст — в модели [`ONBOARDING_STEPS`](../../features/onboarding/steps.ts:27).
 */
export default function OnboardingCostScreen() {
  return <OnboardingStepScreen stepKey="cost" />;
}
