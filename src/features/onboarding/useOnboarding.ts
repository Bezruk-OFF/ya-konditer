/**
 * Хук онбординга (этап 6, §10.2). Тонкая обёртка над снимком настроек заказов:
 * отдаёт шаги, решение «показывать ли» и завершение показа. Экран —
 * `src/app/onboarding/` — использует хук, сам он тестируется без React.
 */

import { useCallback, useEffect } from 'react';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { useOrdersStore } from '@/features/orders/CompositionProvider';
import { useSettings } from '@/features/orders/hooks';

import { shouldShowOnboarding } from './onboarding';
import { ONBOARDING_STEPS } from './steps';
import type { OnboardingStep } from './steps';

/** Публичный результат хука онбординга. */
export interface OnboardingState {
  /** Шаги онбординга (три экрана). */
  steps: readonly OnboardingStep[];
  /** Показывать ли онбординг. */
  visible: boolean;
  /** Загружен ли снимок настроек: до этого решение ещё неполно. */
  loaded: boolean;
  /** Помечает онбординг показанным (`onboarding_completed = true`). */
  complete: () => Promise<void>;
}

/** Читает состояние онбординга и даёт действие завершения. */
export function useOnboarding(): OnboardingState {
  const api = useOrdersStore();
  const { values, loaded } = useSettings();

  useEffect(() => {
    // Снимок настроек нужен, чтобы решить «показывать ли».
    void api.loadSettings();
  }, [api]);

  const complete = useCallback(async (): Promise<void> => {
    await api.setSetting('onboarding_completed', true);
  }, [api]);

  const visible =
    loaded &&
    shouldShowOnboarding({
      completed: values.onboarding_completed,
      databaseSupported: isDatabaseSupported(),
    });

  return { steps: ONBOARDING_STEPS, visible, loaded, complete };
}
