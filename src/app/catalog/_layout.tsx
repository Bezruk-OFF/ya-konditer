import { Stack } from 'expo-router';

/**
 * Layout маршрутов каталога.
 *
 * Список, карточка, создание и редактирование живут вне таб-бара — так же, как
 * клиенты и заказы: кондитер открывает изделие адресно, а не переключает
 * вкладки. Заголовки рисуют сами экраны, поэтому шапка навигатора скрыта.
 */
export default function CatalogLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
