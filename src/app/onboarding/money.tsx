import { OnboardingStepScreen } from '@/features/onboarding/components/OnboardingStepScreen';

/**
 * Экран онбординга 2 из 3 — «Деньги» (этап 6, §10.2).
 *
 * Текст шага — в модели [`ONBOARDING_STEPS`](../../features/onboarding/steps.ts:27).
 */
export default function OnboardingMoneyScreen() {
  return <OnboardingStepScreen stepKey="money" />;
}
