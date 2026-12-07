import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { fontSize, palette } from '@/ui/theme';

/**
 * Тип иконки берётся из набора Ionicons, чтобы нельзя было опечататься
 * в названии и получить пустой квадрат вместо иконки.
 */
type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Единый рендер иконки таба: убирает пять почти одинаковых стрелочных функций.
 *
 * Цвет приходит от навигатора как ColorValue (строка, число или null),
 * а Ionicons принимает только строку. Числовые и пустые значения приводим
 * к фирменному цвету какао: иконка таба не должна исчезать.
 */
function tabIcon(name: IoniconName) {
  return function TabBarIcon({ color, size }: { color: ColorValue; size: number }) {
    const safeColor = typeof color === 'string' ? color : palette.cocoa500;
    return <Ionicons name={name} color={safeColor} size={size} />;
  };
}

/**
 * Таб-бар из пяти разделов.
 *
 * Настройки сознательно не вынесены в таб: они нужны редко и не должны
 * отнимать место у ежедневных действий кондитера. Попасть в них можно
 * из шапки раздела «Финансы».
 */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.cocoa500,
        tabBarInactiveTintColor: palette.textMuted,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
        tabBarLabelStyle: {
          fontSize: fontSize.caption,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Сегодня', tabBarIcon: tabIcon('today') }} />
      <Tabs.Screen
        name="calendar"
        options={{ title: 'Календарь', tabBarIcon: tabIcon('calendar') }}
      />
      <Tabs.Screen name="orders" options={{ title: 'Заказы', tabBarIcon: tabIcon('receipt') }} />
      <Tabs.Screen name="clients" options={{ title: 'Клиенты', tabBarIcon: tabIcon('people') }} />
      <Tabs.Screen name="finance" options={{ title: 'Финансы', tabBarIcon: tabIcon('wallet') }} />
    </Tabs>
  );
}
