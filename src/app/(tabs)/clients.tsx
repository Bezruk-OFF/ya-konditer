import { FlashList } from '@shopify/flash-list';
import { router, useSitemap, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { ClientListItem } from '@/features/clients/components/ClientListItem';
import { clientReadError } from '@/features/clients/clientMessages';
import { useClients } from '@/features/clients/hooks';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, radius, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран «Клиенты» — §2 `plans/STAGE-3-CLIENTS.md`.
 *
 * Список клиентов с поиском по имени и **всем** телефонам: совпадения считает
 * репозиторий (он единственный знает про архивную колонку и новые таблицы,
 * решение №9), а экран передаёт строку поиска в кэш с небольшой задержкой.
 *
 * Строка показывает имя, производный статус (§3, решение №11), число
 * неотменённых заказов и сумму их сохранённых итогов. Это «Сумма заказов»,
 * а не полученные платежи. Порядок — «Текущий → Новый → Остывшие», затем по
 * имени: действующие клиенты выше, чтобы не искать их среди старых.
 *
 * Пустое состояние всегда объясняет следующий шаг и даёт кнопку (§2).
 */

const CLIENT_DETAIL_ROUTE = '/client/[id]';
const NEW_CLIENT_ROUTE = '/client/new';
const SEARCH_DEBOUNCE_MS = 300;

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы не вести на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function ClientsScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Клиенты
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <ClientsContent />;
}

function ClientsContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  /*
    ПЕРЕСМОТР (правка №19, EDIT-24, визуальный гейт). Это ТАБ-экран: нижний inset
    уже учтён таб-баром, поэтому `edges` без `'bottom'` и FAB без прибавки
    `insets.bottom` — иначе отступ удваивается.
  */
  const theme = useTheme();
  const sitemap = useSitemap();
  const canOpen = hasRoute(sitemap, CLIENT_DETAIL_ROUTE);
  const canCreate = hasRoute(sitemap, NEW_CLIENT_ROUTE);

  // Поле поиска живёт в локальном состоянии, а в кэш строка попадает с
  // задержкой: список не перечитывается на каждую букву, но ввод не «лагает».
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  const handleQueryChange = (text: string) => {
    setQueryInput(text);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(text), SEARCH_DEBOUNCE_MS);
  };

  const { rows, isLoading, isStale, isError, error, reload } = useClients(query);

  const openClient = (id: string) => {
    if (canOpen) router.push({ pathname: CLIENT_DETAIL_ROUTE, params: { id } } as Href);
  };
  const createClient = () => {
    if (canCreate) router.push(NEW_CLIENT_ROUTE as Href);
  };

  const searching = query.trim() !== '';
  const showInitialLoading = isLoading && rows.length === 0;
  const isUpdating = isStale && rows.length > 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>
          Клиенты
        </Text>
        <TextInput
          accessibilityLabel="Поиск по имени или телефону"
          placeholder="Поиск: имя или телефон"
          placeholderTextColor={theme.palette.textMuted}
          value={queryInput}
          onChangeText={handleQueryChange}
          style={styles.input}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>

      <FlashList
        style={styles.body}
        data={showInitialLoading || isError ? [] : rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={ClientSeparator}
        renderItem={({ item }) => (
          <ClientListItem client={item} onPress={canOpen ? openClient : undefined} />
        )}
        ListHeaderComponent={
          isUpdating ? (
            <Text accessibilityLiveRegion="polite" style={styles.updating}>
              Обновляем список…
            </Text>
          ) : null
        }
        ListEmptyComponent={
          showInitialLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={theme.palette.cocoa500} />
              <Text style={styles.stateText}>Загружаем клиентов…</Text>
            </View>
          ) : isError ? (
            <Card muted style={styles.stateCard}>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось загрузить клиентов
              </Text>
              <Text style={styles.stateText}>{clientReadError(error)}</Text>
              <Button
                title="Повторить загрузку"
                variant="secondary"
                onPress={() => void reload()}
              />
            </Card>
          ) : searching ? (
            <EmptyState
              title="Никого не нашли"
              description="Проверьте имя или телефон либо очистите поиск. Можно создать нового клиента."
              actionTitle="Очистить поиск"
              onAction={() => {
                clearTimeout(debounceRef.current);
                setQueryInput('');
                setQuery('');
              }}
            />
          ) : (
            <EmptyState
              title="Клиентов пока нет"
              description={
                canCreate
                  ? 'Создайте клиента или оформите заказ — при оформлении клиент добавится сам.'
                  : 'Список появится, когда добавите первого клиента.'
              }
              actionTitle={canCreate ? 'Новый клиент' : undefined}
              onAction={canCreate ? createClient : undefined}
            />
          )
        }
        ListFooterComponent={
          rows.length > 0 && searching ? (
            <Text style={styles.footerText}>Показаны все совпадения по запросу.</Text>
          ) : null
        }
      />

      {canCreate ? (
        <View style={styles.fab}>
          <Button title="Новый клиент" fullWidth onPress={createClient} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** Промежуток между карточками: списку нужен воздух. */
function ClientSeparator() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    panel: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm },
    title: { color: theme.palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
    input: {
      backgroundColor: theme.palette.surface,
      borderColor: theme.palette.borderStrong,
      borderWidth: 1,
      borderRadius: radius.md,
      color: theme.palette.cocoa900,
      fontSize: fontSize.body,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    body: { flex: 1 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: 96, paddingTop: spacing.sm },
    updating: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      paddingBottom: spacing.sm,
    },
    centered: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
    stateCard: { gap: spacing.sm },
    stateText: { color: theme.palette.cocoa700, fontSize: fontSize.body, lineHeight: 22 },
    errorTitle: { color: theme.palette.danger, fontSize: fontSize.subtitle, fontWeight: '600' },
    separator: { height: spacing.sm },
    footerText: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      textAlign: 'center',
      paddingTop: spacing.md,
    },
    /** Таб-экран: нижний inset уже учтён таб-баром (EDIT-24, визуальный гейт). */
    fab: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg },
  });
