import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from './Button';
import { fontSize, radius, spacing } from './theme';
import { useThemedStyles } from './useThemedStyles';
import type { ThemeValue } from './ThemeProvider';

export type SheetProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
  /**
   * Оборачивать ли содержимое в вертикальный `ScrollView`.
   *
   * Вложенный список (`FlatList`/`VirtualizedList`) внутри такого `ScrollView`
   * даёт предупреждение о вложенности и ломает оконную виртуализацию.
   * Когда содержимое — это само по себе прокручиваемое окно (например,
   * колёсный выбор даты), `ScrollView` не нужен: передайте `false`.
   */
  scrollable?: boolean;
};

/** Supply the initiator for explicit native screen-reader focus restoration.
 * React Native Web's Modal already traps focus and restores its previous element.
 */
export const SheetTriggerContext = createContext<RefObject<ComponentRef<
  typeof View
> | null> | null>(null);

export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
  dismissible = true,
  scrollable = true,
}: SheetProps) {
  const styles = useThemedStyles(createStyles);
  const trigger = useContext(SheetTriggerContext);
  const wasVisible = useRef(false);
  useEffect(() => {
    const closing = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (!closing || Platform.OS === 'ios') return;
    const frame = requestAnimationFrame(() => restoreTriggerFocus(trigger));
    return () => cancelAnimationFrame(frame);
  }, [trigger, visible]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || typeof document === 'undefined') return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (dismissible) onClose();
    };
    document.addEventListener('keyup', escape, true);
    return () => document.removeEventListener('keyup', escape, true);
  }, [visible, dismissible, onClose]);
  const requestClose = () => {
    if (!dismissible) return;
    Keyboard.dismiss();
    onClose();
  };

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Button title="Закрыть" onPress={requestClose} variant="ghost" disabled={!dismissible} />
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={Platform.OS === 'web' ? 'none' : 'fade'}
      onRequestClose={requestClose}
      onDismiss={() => restoreTriggerFocus(trigger)}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          tabIndex={-1}
          style={StyleSheet.absoluteFill}
          disabled={!dismissible}
          onPress={requestClose}
        />
        <SafeAreaView
          style={styles.sheet}
          edges={['left', 'right', 'bottom']}
          accessibilityViewIsModal
        >
          {scrollable ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.content}
            >
              {header}
              {children}
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </ScrollView>
          ) : (
            <View style={styles.content}>
              {header}
              {children}
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </View>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function restoreTriggerFocus(trigger: RefObject<ComponentRef<typeof View> | null> | null) {
  if (!trigger?.current) return;
  trigger.current.focus();
  if (Platform.OS !== 'web') AccessibilityInfo.sendAccessibilityEvent(trigger.current, 'focus');
}

/** Стили-фабрика: цвета из runtime-темы, кэш — [`useThemedStyles`](useThemedStyles.ts:1). */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.palette.overlay },
    sheet: {
      width: '100%',
      maxWidth: 600,
      maxHeight: '91%',
      flexShrink: 1,
      alignSelf: 'center',
      backgroundColor: theme.palette.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
    },
    content: { padding: spacing.lg, gap: spacing.md },
    header: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      flexShrink: 1,
      fontSize: fontSize.title,
      fontWeight: '700',
      color: theme.palette.cocoa900,
    },
    footer: {
      gap: spacing.sm,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: theme.palette.border,
    },
  });
