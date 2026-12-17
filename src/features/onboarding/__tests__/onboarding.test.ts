/**
 * Тесты логики онбординга (этап 6, §10.2). Модель чистая: решение «показывать
 * ли» и шаги проверяются без React и без устройства.
 */

import { shouldShowOnboarding } from '../onboarding';
import {
  ONBOARDING_STEPS,
  isLastOnboardingStep,
  nextOnboardingStep,
  onboardingStepCount,
} from '../steps';

describe('shouldShowOnboarding: решение «показывать ли онбординг»', () => {
  it('показывает, пока флаг не установлен и БД доступна', () => {
    expect(shouldShowOnboarding({ completed: false, databaseSupported: true })).toBe(true);
  });

  it('не показывает, если онбординг уже завершён', () => {
    expect(shouldShowOnboarding({ completed: true, databaseSupported: true })).toBe(false);
  });

  it('не показывает и не блокирует приложение при недоступной БД (web)', () => {
    expect(shouldShowOnboarding({ completed: false, databaseSupported: false })).toBe(false);
  });
});

describe('шаги онбординга', () => {
  it('содержит три экрана по трём вопросам продукта', () => {
    expect(onboardingStepCount()).toBe(3);
    expect(ONBOARDING_STEPS.map((step) => step.key)).toEqual(['orders', 'money', 'cost']);
    expect(ONBOARDING_STEPS.every((step) => step.title.length > 0)).toBe(true);
  });

  it('последним шагом считается третий (индекс 2)', () => {
    expect(isLastOnboardingStep(0)).toBe(false);
    expect(isLastOnboardingStep(1)).toBe(false);
    expect(isLastOnboardingStep(2)).toBe(true);
  });

  it('следующий шаг не выходит за границу последнего', () => {
    expect(nextOnboardingStep(0)).toBe(1);
    expect(nextOnboardingStep(1)).toBe(2);
    expect(nextOnboardingStep(2)).toBe(2);
    expect(nextOnboardingStep(-5)).toBe(1);
  });
});
