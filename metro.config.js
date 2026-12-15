/**
 * Конфигурация Metro для Expo SDK 58.
 *
 * Два дополнения к стандартному конфигу Expo, и оба обязательны:
 *
 * 1. **wasm в assetExts.** `expo-sqlite` на web работает на WebAssembly
 *    (`wa-sqlite.wasm`). Без этого расширения сборка падает с
 *    «Unable to resolve ./wa-sqlite/wa-sqlite.wasm» — то есть приложение
 *    не соберётся вообще ни для одной платформы.
 * 2. **COEP/COOP заголовки.** WebAssembly-версии SQLite нужен
 *    `SharedArrayBuffer`, а браузер отдаёт его только в «кросс-изолированном»
 *    контексте. Заголовки ниже создают такой контекст при локальной разработке.
 *    Для публикации те же заголовки настраиваются на хостинге — это уже
 *    забота этапа сборки, а не этого файла.
 *
 * Миграции Drizzle подключаются как обычный TypeScript
 * (`src/data/migrations/bundle.generated.ts`), поэтому расширять
 * `sourceExts` под `.sql` не нужно: Metro разберёт SQL парсером JavaScript
 * и упадёт на `CREATE TABLE`.
 */
const path = require('path');

const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

/**
 * Два перенаправления модулей для графика выручки
 * (`react-native-gifted-charts`). Оба нужны, чтобы экран «Финансы» открывался
 * на web и Android, и ни одно не правит код в `node_modules`.
 *
 * 1. **Исходники вместо `dist`.** Готовая сборка библиотеки делает
 *    `require('tslib')`, а `tslib` отсутствует в дереве зависимостей (новые
 *    пакеты в этом этапе запрещены). Исходники пакета `tslib` не требуют.
 * 2. **Шим линейного градиента.** На web библиотека ищет
 *    `react-native-linear-gradient`, затем `expo-linear-gradient`, и, не найдя
 *    ни одного, бросает ошибку при загрузке модуля — экран падал бы целиком.
 *    Подставляем собственный шим на `react-native-svg` (уже в зависимостях):
 *    [`src/lib/linearGradientShim.tsx`](src/lib/linearGradientShim.tsx:1).
 *
 * Типы по-прежнему берутся из пакета, поэтому импорт в компонентах остаётся
 * обычным: `import { BarChart } from 'react-native-gifted-charts'`.
 */
const giftedChartsEntry = path.resolve(
  __dirname,
  'node_modules/react-native-gifted-charts/src/index.tsx',
);
const linearGradientShim = path.resolve(__dirname, 'src/lib/linearGradientShim.tsx');
const upstreamResolveRequest = config.resolver.resolveRequest;

/** Что подменить до стандартного разрешения Metro. */
const MODULE_ALIASES = {
  'react-native-gifted-charts': giftedChartsEntry,
  'react-native-linear-gradient': linearGradientShim,
  'expo-linear-gradient': linearGradientShim,
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const target = MODULE_ALIASES[moduleName] ?? moduleName;

  return upstreamResolveRequest
    ? upstreamResolveRequest(context, target, platform)
    : context.resolveRequest(context, target, platform);
};

// Заголовки нужны только dev-серверу: они разрешают браузеру SharedArrayBuffer,
// без которого web-версия SQLite не запускается.
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const enhancedMiddleware = enhanceMiddleware
    ? enhanceMiddleware(middleware, metroServer)
    : middleware;

  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    return enhancedMiddleware(req, res, next);
  };
};

module.exports = config;
