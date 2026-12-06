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
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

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
