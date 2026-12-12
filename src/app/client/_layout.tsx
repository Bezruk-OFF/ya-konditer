import { Stack } from 'expo-router';

/**
 * Layout маршрутов клиента.
 *
 * Карточка, создание и редактирование живут вне таб-бара — так же, как
 * карточка заказа: кондитер открывает их адресно, а не переключает вкладки.
 * Заголовки рисуют сами экраны, поэтому шапка навигатора скрыта.
 */
export default function ClientLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
