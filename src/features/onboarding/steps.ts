/**
 * Модель шагов онбординга (этап 6, §10.2 `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Три статических экрана по трём вопросам продукта. Здесь только данные и
 * чистые функции над ними: экран (`src/app/onboarding/`) — тонкий рендер,
 * поэтому модель тестируется без React.
 *
 * Иллюстраций-ассетов нет (допущение A8): экран рисует заглушку из токенов
 * темы и иконки `@expo/vector-icons`.
 */

/** Ключ шага: совпадает с индексом экрана онбординга. */
export type OnboardingStepKey = 'orders' | 'money' | 'cost';

/** Описание одного экрана онбординга. */
export interface OnboardingStep {
  key: OnboardingStepKey;
  /** Заголовок экрана. */
  title: string;
  /** Ведущая строка-объяснение. */
  description: string;
  /** Короткие пункты «что внутри». */
  points: readonly string[];
}

/** Три экрана онбординга в порядке показа (§10.2). */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    key: 'orders',
    title: 'Заказы и сроки',
    description: 'Что делать сегодня и завтра',
    points: [
      'Заказы с датами и статусами от «Новый» до «Выдан»',
      'Напоминания о сроке выдачи — за день и в день выдачи',
    ],
  },
  {
    key: 'money',
    title: 'Деньги',
    description: 'Выручка, получено, остаток',
    points: ['Предоплата и доплаты по заказу', 'Финансы по дням и неделям — без таблиц'],
  },
  {
    key: 'cost',
    title: 'Себестоимость и маржа',
    description: 'Рецепты, себестоимость, рекомендуемая цена',
    points: ['Рецепт изделия и его себестоимость', 'Рекомендуемая цена по целевой марже'],
  },
];

/** Число шагов онбординга. */
export function onboardingStepCount(): number {
  return ONBOARDING_STEPS.length;
}

/** Является ли шаг последним (на нём кнопка «Начать»). */
export function isLastOnboardingStep(index: number): boolean {
  return index >= ONBOARDING_STEPS.length - 1;
}

/** Индекс следующего шага; на последнем остаётся прежним. */
export function nextOnboardingStep(index: number): number {
  if (!Number.isFinite(index)) return 0;
  const safe = Math.max(0, Math.trunc(index));
  return Math.min(safe + 1, ONBOARDING_STEPS.length - 1);
}
