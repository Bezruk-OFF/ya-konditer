import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Фото изделия в списке и форме (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Каталог хранит не содержимое файла, а путь или ссылку (`products.photo_uri`):
 * показ изображения — забота интерфейса. Компонент закрывает три случая:
 *
 * - фото нет — показываем мягкую заглушку с подсказкой, а не пустое место:
 *   кондитер должен понимать, что снимок можно добавить;
 * - путь битый или файл недоступен — ошибка загрузки не должна ломать список,
 *   поэтому заглушка заменяет изображение и остаётся понятной подпись;
 * - фото есть и читается — показываем его с обрезкой по размеру плитки.
 *
 * Компонент презентационный: он не открывает галерею и не копирует файл,
 * только отображает переданный путь или ссылку.
 */

export type ProductPhotoProps = {
  /** Путь к файлу или ссылка; `null` — фото нет. */
  uri: string | null;
  /** Сторона квадрата плитки в точках. */
  size?: number;
  /** Подпись для чтения с экрана: что за изделие на снимке. */
  label: string;
};

export function ProductPhoto({ uri, size = 64, label }: ProductPhotoProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const [failed, setFailed] = useState(false);
  const hasPhoto = uri !== null && uri.trim() !== '' && !failed;
  const box = { width: size, height: size };

  if (!hasPhoto) {
    return (
      <View
        style={[styles.placeholder, box]}
        accessibilityRole="image"
        accessibilityLabel={`${label}: фото не добавлено`}
      >
        <Text style={styles.placeholderText}>без фото</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: uri as string }}
      style={[styles.image, box]}
      contentFit="cover"
      transition={150}
      accessibilityRole="image"
      accessibilityLabel={`${label}: фото изделия`}
      onError={() => setFailed(true)}
    />
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    image: {
      borderRadius: radius.md,
      backgroundColor: theme.palette.surfaceMuted,
    },
    placeholder: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      borderStyle: 'dashed',
      backgroundColor: theme.palette.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xs,
    },
    placeholderText: {
      fontSize: fontSize.caption,
      color: theme.palette.textMuted,
      textAlign: 'center',
    },
  });
