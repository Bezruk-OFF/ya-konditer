import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';

import { useOnboarding } from '../useOnboarding';

/**
 * Показ онбординга при первом запуске (этап 6, §10.2).
 *
 * Решение «показывать ли» принимает чистая функция
 * [`shouldShowOnboarding()`](../onboarding.ts:25) через хук
 * [`useOnboarding()`](../useOnboarding.ts:30): он виден, пока
 * `onboarding_completed = false` и база доступна. При недоступной БД
 * (web-предпросмотр) онбординг не показывается и приложение не блокируется.
 *
 * Гейт не рисует интерфейс: он лишь перенаправляет на маршрут `/onboarding`
 * один раз, когда тот должен показаться. Повторные редиректы не запускаются —
 * `visible` становится `false` после завершения, а `pathname` на самом
 * онбординге уже не совпадает с целевым.
 */
export function OnboardingGate() {
  const { visible, loaded } = useOnboarding();
  const pathname = usePathname();
  const onOnboarding = pathname.startsWith('/onboarding');

  useEffect(() => {
    if (!loaded || !visible || onOnboarding) return;
    router.replace('/onboarding');
  }, [loaded, visible, onOnboarding]);

  return null;
}
