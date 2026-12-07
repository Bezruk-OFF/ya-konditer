import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { OrderWizard } from '@/features/orders/components/OrderWizard';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

export default function NewOrderRoute() {
  const { dueDate } = useLocalSearchParams<{ dueDate?: string | string[] }>();
  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title="Данные недоступны в этом режиме"
          description="Чтобы оформить заказ, откройте приложение на устройстве с локальной базой."
          actionTitle="К заказам"
          onAction={() => router.replace('/orders')}
        />
      </SafeAreaView>
    );
  }
  return <OrderWizard dueDate={dueDate} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: palette.background,
  },
});
