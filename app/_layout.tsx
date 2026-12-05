import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { palette } from '@/ui/theme';

/**
 * Корневой layout приложения.
 *
 * Здесь намеренно нет никакой логики: только провайдеры и объявление
 * навигационного стека. Инициализация базы данных и планировщика
 * уведомлений появится на этапе 1 отдельным хуком, чтобы этот файл
 * оставался читаемым до конца жизни проекта.
 */
export default function RootLayout() {
    return (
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
    );
}
