import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { ClientForm } from '@/features/clients/components/ClientForm';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

/**
 * Маршрут редактирования клиента — §3 `plans/STAGE-3-CLIENTS.md`.
 *
 * Форма та же, что при создании; здесь передаётся `clientId`. Значимые даты и
 * напоминания правятся именно тут: карточка лишь показывает ближайшее вхождение
 * и состояние, а включение напоминания требует запроса разрешения ОС (§5).
 *
 * Без корректного `id` экран не монтирует форму: редактировать нечего,
 * поэтому показываем понятный выход к списку.
 */
export default function EditClientRoute() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? null : params.id;

  if (!isDatabaseSupported() || id === null) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title={id === null ? 'Клиент не выбран' : 'Данные недоступны в этом режиме'}
          description={
            id === null
              ? 'Откройте карточку клиента и нажмите «Редактировать».'
              : 'Редактирование работает на устройстве с локальной базой.'
          }
          actionTitle="К клиентам"
          onAction={() => router.replace('/clients')}
        />
      </SafeAreaView>
    );
  }

  return (
    <ClientForm
      clientId={id}
      // Форма открывается push'ем поверх карточки, поэтому после сохранения
      // достаточно вернуться назад. `replace` на ту же карточку добавлял бы
      // второй её экземпляр в стек, и одиночный «Назад» не возвращал к списку
      // (дефект G). Без истории (прямая ссылка) открываем карточку заменой.
      onSaved={(clientId) => {
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/client/[id]', params: { id: clientId } });
      }}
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
