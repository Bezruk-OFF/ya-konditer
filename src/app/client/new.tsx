import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { ClientForm } from '@/features/clients/components/ClientForm';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

/**
 * Маршрут создания клиента — §2–§3 `plans/STAGE-3-CLIENTS.md`.
 *
 * Форма одна на создание и редактирование; здесь передаётся `clientId = null`.
 * После сохранения открываем карточку, чтобы кондитер сразу увидел результат
 * и мог добавить заказ. Черновик формы живёт в локальном хранилище и переживает
 * перезапуск приложения.
 */
export default function NewClientRoute() {
  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title="Данные недоступны в этом режиме"
          description="Чтобы добавить клиента, откройте приложение на устройстве с локальной базой."
          actionTitle="К клиентам"
          onAction={() => router.replace('/clients')}
        />
      </SafeAreaView>
    );
  }

  return (
    <ClientForm
      clientId={null}
      onSaved={(id) => router.replace({ pathname: '/client/[id]', params: { id } })}
      onLeave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/clients');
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
