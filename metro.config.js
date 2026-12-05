/**
 * Конфигурация Metro для Expo SDK 58.
 *
 * Пока не расширяем стандартное поведение: Expo сам поддерживает SVG, шрифты
 * и загрузку ассетов. Файл существует как точка расширения — добавление
 * svgr, монорепозитория или собственного resolver'а не потребует правок
 * в других местах проекта.
 *
 * Экспорт типов и функций алиаса `@/` уже настроен в tsconfig.json и babel.config.js.
 */
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

module.exports = config;
