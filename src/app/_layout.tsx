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
import { useThemeSettings } from '@/features/orders/hooks';
import { RecipesServiceProvider } from '@/features/recipes/CompositionProvider';
import { ThemeProvider, useTheme } from '@/ui/ThemeProvider';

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
 * 4. `SettingsThemeProvider` читает режим и светлую схему из снимка настроек
 *    и раздаёт эффективную палитру (правка №3, EDIT-8 §4.1). Провайдер живёт
 *    **внутри** слоя данных (там доступен снимок настроек) и **снаружи**
 *    навигации, чтобы `Stack`, `Tabs` и `StatusBar` видели контекст темы.
 * 5. Остальные провайдеры — жесты и безопасные зоны — про интерфейс.
 *
 * На web база подключается только при подтверждённой поддержке браузером
 * (см. `isDatabaseSupported`). Иначе `SQLiteProvider` не монтируется вовсе:
 * он открывает базу сразу при рендере и упал бы раньше любых проверок,
 * показывая вместо интерфейса невнятную ошибку миграции. Так web остаётся
 * режимом предпросмотра вёрстки, а работа с данными — на Android. Тема на web
 * без базы раздаётся предварительной `system`-темой: настроек ещё нет.
 *
 * GestureHandlerRootView обязателен для жестов (свайп по карточке заказа,
 * перетаскивание позиции в составе) и должен оборачивать всё приложение.
 */

/** Экраны приложения: читают эффективную тему для `StatusBar` и фона стека. */
function AppScreens() {
  const theme = useTheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/*
          ПЕРЕСМОТР (правка №3, EDIT-8 §4.2). Прежний хардкод
          `<StatusBar style="dark" />` заменён на стиль по эффективной теме:
          в светлой теме содержимое строки тёмное, в тёмной — светлое.
        */}
        <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.palette.background },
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
          {/*
            «Реестры подсказок» (правка №6 EDIT-11, §7.1–§7.2) — сосед профиля
            в корневом стеке: поводы и названия дат правят редко, отдельной
            вкладки они не заслуживают. Регистрация нужна, чтобы ссылка из
            профиля (и «Управлять» из формы) не вела в 404.
          */}
          <Stack.Screen name="preset-registries" />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Тонкая обёртка, читающая тему из снимка настроек (§4.1 EDIT-8).
 *
 * Разделена с [`ThemeProvider`](ThemeProvider.tsx:…), чтобы визуальный
 * примитив не зависел от слоя данных и не создавал циклический импорт
 * `ui` → `features`. До загрузки снимка `loaded === false`, и `ThemeProvider`
 * показывает предварительную `system`-тему — «мигания» при старте нет (§2 п. 9).
 */
function SettingsThemeProvider({ children }: { children: React.ReactNode }) {
  const { mode, scheme, loaded } = useThemeSettings();

  return (
    <ThemeProvider mode={mode} lightScheme={scheme} loaded={loaded}>
      {children}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  if (!isDatabaseSupported()) {
    // Web без базы: настроек нет, тема берётся предварительной `system`.
    return (
      <ThemeProvider>
        <AppScreens />
      </ThemeProvider>
    );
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
                  {/* Тема читается из снимка настроек внутри слоя данных:
                      провайдер видит `theme_mode`/`theme_scheme` и раздаёт
                      эффективную палитру навигации (правка №3, EDIT-8 §4.1). */}
                  <SettingsThemeProvider>
                    <AppScreens />
                    {/* Гейт онбординга живёт внутри провайдеров: ему нужен снимок
                        настроек, чтобы решить «показывать ли» (§10.2). Сам он
                        ничего не рисует — только уводит на `/onboarding` один раз. */}
                    <OnboardingGate />
                  </SettingsThemeProvider>
                </FinanceServiceProvider>
              </RecipesServiceProvider>
            </CatalogServiceProvider>
          </ClientsServiceProvider>
        </OrdersServiceProvider>
      </DatabaseProvider>
    </SQLiteProvider>
  );
}
