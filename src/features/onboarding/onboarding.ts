/**
 * Решение «показывать ли онбординг» (этап 6, §10.2
 * `plans/STAGE-6-NOTIFICATIONS.md`).
 *
 * Чистая функция: показывает онбординг один раз, пока `onboarding_completed`
 * равен `false`, и **не** блокирует приложение при недоступной БД
 * (web-предпросмотр): при `databaseSupported = false` онбординг не показывается.
 * Экран — тонкий рендер, а это решение покрывается тестами без React.
 */

/** Вход решения: флаг «показан ранее» и доступность БД. */
export interface OnboardingDecisionInput {
  /** `settings.onboarding_completed`. */
  completed: boolean;
  /** Доступна ли база на текущей платформе (`isDatabaseSupported()`). */
  databaseSupported: boolean;
}

/**
 * Показывать ли онбординг.
 *
 * `false`, если он уже показан или база недоступна (web-предпросмотр без
 * кросс-изолированного контекста) — онбординг не должен блокировать приложение.
 */
export function shouldShowOnboarding(input: OnboardingDecisionInput): boolean {
  return input.databaseSupported && !input.completed;
}
