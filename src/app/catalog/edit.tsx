import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { ProductForm } from '@/features/catalog/components/ProductForm';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

/**
 * Маршрут редактирования изделия — §7 `plans/STAGE-3-CLIENTS.md`.
 *
 * Форма та же, что при создании; здесь передаётся `productId`. Без корректного
 * `id` экран не монтирует форму: редактировать нечего, поэтому показываем
 * понятный выход к каталогу.
 */
export default function EditProductRoute() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? null : params.id;

  if (!isDatabaseSupported() || id === null) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title={id === null ? 'Изделие не выбрано' : 'Данные недоступны в этом режиме'}
          description={
            id === null
              ? 'Откройте карточку изделия и нажмите «Редактировать».'
              : 'Редактирование работает на устройстве с локальной базой.'
          }
          actionTitle="К каталогу"
          onAction={() => router.replace('/catalog')}
        />
      </SafeAreaView>
    );
  }

  return (
    <ProductForm
      productId={id}
      // Тот же дефект, что и в форме клиента (G): форма открывается push'ем
      // поверх карточки, и `replace` на карточку оставлял два её экземпляра
      // в стеке. Возврат назад — форма уже над карточкой; без истории (прямая
      // ссылка) показываем карточку заменой.
      onSaved={(productId) => {
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/catalog/[id]', params: { id: productId } });
      }}
      onLeave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/catalog');
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: palette.background,
  },
});
