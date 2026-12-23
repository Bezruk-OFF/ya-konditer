import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DatabaseProvider, initializeDatabase, isDatabaseSupported } from '@/data/DatabaseProvider';
import { DATABASE_NAME } from '@/data/db';
import { CatalogServiceProvider } from '@/features/catalog/CompositionProvider';
import { ClientsServiceProvider } from '@/features/clients/CompositionProvider';
import { FinanceServiceProvider } from '@/features/finance/CompositionProvider';
import { OnboardingGate } from '@/features/onboarding/components/OnboardingGate';
import { OrdersServiceProvider } from '@/features/orders/CompositionProvider';
import { RecipesServiceProvider } from '@/features/recipes/CompositionProvider';
import { palette } from '@/ui/theme';

/**
 * Анимация исчезновения заставки: короткое плавное затухание.
 * Резкое появление интерфейса выглядит как сбой, плавное — как готовность.
 */
SplashScreen.setOptions({ duration: 400, fade: true });

/**
 * Корневой layout приложения.
 *
 * Порядок провайдеров повторяет путь данных:
 *
 * 1. `SQLiteProvider` открывает файл базы и вызывает `initializeDatabase` —
 *    настройки соединения и миграции. Пока они не применились, экраны
 *    не отрисовываются: показать пустой список заказов раньше времени значит
 *    напугать кондитера «пропавшими» заказами.
 * 2. `DatabaseProvider` создаёт экземпляр Drizzle и раздаёт его экранам.
 * 3. `OrdersServiceProvider` собирает сервис заказов и единый кэш поверх этой
 *    базы: «Сегодня», «Календарь» и карточка читают один снимок (§4).
 * 4. Остальные провайдеры — жесты и безопасные зоны — про интерфейс.
 *
 * На web база подключается только при подтверждённой поддержке браузером
 * (см. `isDatabaseSupported`). Иначе `SQLiteProvider` не монтируется вовсе:
 * он открывает базу сразу при рендере и упал бы раньше любых проверок,
 * показывая вместо интерфейса невнятную ошибку миграции. Так web остаётся
 * режимом предпросмотра вёрстки, а работа с данными — на Android.
 *
 * GestureHandlerRootView обязателен для жестов (свайп по карточке заказа,
 * перетаскивание позиции в составе) и должен оборачивать всё приложение.
 */
export default function RootLayout() {
  const screens = (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.background },
          }}
        >
          <Stack.Screen name="(tabs)" />
          {/*
            Онбординг — первый запуск (§10.2): три статических экрана живут
            вне таб-бара, показ запускает `OnboardingGate` по настройке
            `onboarding_completed`. Маршрут регистрируется, чтобы редирект
            не вёл в 404.
          */}
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="client" />
          <Stack.Screen name="catalog" />
          {/*
            Справочник ингредиентов и редактор рецепта — разделы этапа 4.
            Живут рядом с каталогом, вне таб-бара: ингредиенты и рецепты правят
            адресно, а не переключают вкладки (§7.2, §8 плана).
          */}
          <Stack.Screen name="ingredients" />
          <Stack.Screen name="recipe" />
          {/*
            ЛК живёт ВНЕ таб-бара (§5): маршрут `/profile` — сосед вкладок
            в корневом Stack, а не шестая вкладка. Настройки нужны редко
            и не должны отнимать место у ежедневных действий.
          */}
          <Stack.Screen name="profile" />
          {/*
            «Настройки календаря» (правка №2 EDIT-7, §2 п. 7) — тоже сосед
            вкладок в корневом стеке, а не шестая вкладка: лимит, значимые даты
            и выходные правят редко. Регистрация в корневом STACK нужна, чтобы
            переход из шапки календаря не вёл в 404.
          */}
          <Stack.Screen name="calendar-settings" />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

  if (!isDatabaseSupported()) {
    return screens;
  }

  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={initializeDatabase}>
      <DatabaseProvider>
        <OrdersServiceProvider>
          {/* Клиентский и каталоговый слои зависят от сервиса заказов: они живут
              внутри `OrdersServiceProvider`, чтобы видеть общий экземпляр базы
              и `deps`. Каталог разделяет с заказами репозиторий изделий. */}
          <ClientsServiceProvider>
            <CatalogServiceProvider>
              {/* Рецепты читают справочник ингредиентов и изделия: провайдер
                  живёт внутри каталога и сервиса заказов, чтобы видеть тот же
                  экземпляр базы. Кэш рецептов не инвалидирует заказы — снимки
                  неприкосновенны (§7.1). */}
              <RecipesServiceProvider>
                {/* Финансы читают заказы, платежи и расходы из того же сервиса
                    заказов: провайдер живёт внутри рецептов, чтобы видеть ту же
                    базу, и НЕ пересоздаёт кэш заказов. Мутация расхода
                    инвалидирует сводку, ряд, топы и затраты заказа; снимки
                    заказов неприкосновенны (§7.1). */}
                <FinanceServiceProvider>
                  {screens}
                  {/* Гейт онбординга живёт внутри провайдеров: ему нужен снимок
                      настроек, чтобы решить «показывать ли» (§10.2). Сам он
                      ничего не рисует — только уводит на `/onboarding` один раз. */}
                  <OnboardingGate />
                </FinanceServiceProvider>
              </RecipesServiceProvider>
            </CatalogServiceProvider>
          </ClientsServiceProvider>
        </OrdersServiceProvider>
      </DatabaseProvider>
    </SQLiteProvider>
  );
}
