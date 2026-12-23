import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { fontSize } from '@/ui/theme';
import { useTheme } from '@/ui/ThemeProvider';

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
 * к акцентному цвету текущей темы: иконка таба не должна исчезать.
 *
 * ПЕРЕСМОТР (правка №3, EDIT-8 §4.3). Прежний фолбэк `palette.cocoa500`
 * был статическим; теперь цвет темы передаётся аргументом — фабрика
 * остаётся модульной, но не «замораживает» светлую палитру.
 */
function tabIcon(name: IoniconName, fallbackColor: string) {
  return function TabBarIcon({ color, size }: { color: ColorValue; size: number }) {
    const safeColor = typeof color === 'string' ? color : fallbackColor;
    return <Ionicons name={name} color={safeColor} size={size} />;
  };
}

/**
 * Таб-бар из пяти разделов.
 *
 * Настройки сознательно не вынесены в таб: они нужны редко и не должны
 * отнимать место у ежедневных действий кондитера. Попасть в них можно
 * из шапки раздела «Финансы».
 *
 * Цвета берутся из runtime-палитры ([`useTheme`](../ui/ThemeProvider.tsx:1)),
 * а не из статической `palette`: при смене темы таб-бар перекрашивается
 * без перезапуска (§4.3 EDIT-8).
 */
export default function TabsLayout() {
  const { palette } = useTheme();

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
      <Tabs.Screen
        name="index"
        options={{ title: 'Сегодня', tabBarIcon: tabIcon('today', palette.cocoa500) }}
      />
      <Tabs.Screen
        name="calendar"
        options={{ title: 'Календарь', tabBarIcon: tabIcon('calendar', palette.cocoa500) }}
      />
      <Tabs.Screen
        name="orders"
        options={{ title: 'Заказы', tabBarIcon: tabIcon('receipt', palette.cocoa500) }}
      />
      <Tabs.Screen
        name="clients"
        options={{ title: 'Клиенты', tabBarIcon: tabIcon('people', palette.cocoa500) }}
      />
      <Tabs.Screen
        name="finance"
        options={{ title: 'Финансы', tabBarIcon: tabIcon('wallet', palette.cocoa500) }}
      />
    </Tabs>
  );
}
