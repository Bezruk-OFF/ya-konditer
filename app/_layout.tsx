import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { palette } from '@/ui/theme';

/**
 * Анимация исчезновения заставки: короткое плавное затухание.
 * Резкое появление интерфейса выглядит как сбой, плавное — как готовность.
 */
SplashScreen.setOptions({ duration: 400, fade: true });

/**
 * Корневой layout приложения.
 *
 * Здесь только провайдеры и объявление навигационного стека: инициализация
 * базы данных и планировщика уведомлений появится на этапе 1 отдельным хуком,
 * чтобы файл оставался читаемым до конца жизни проекта.
 *
 * GestureHandlerRootView обязателен для жестов (свайп по карточке заказа,
 * перетаскивание позиции в составе) и должен оборачивать всё приложение.
 */
export default function RootLayout() {
  return (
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
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
