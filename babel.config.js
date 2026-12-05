/**
 * Babel для Expo SDK 58. Нужен, чтобы работал алиас `@/` в рантайме,
 * а не только в TypeScript. Держим этот файл минимальным: лишний плагин
 * здесь ломает сборку заметно сложнее, чем того стоит.
 */
module.exports = function (api) {
  api.cache(true);

  return {
    presets: ['babel-preset-expo'],
    plugins: [
      [
        'module-resolver',
        {
          root: ['./'],
          alias: {
            '@': './src',
          },
          extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
        },
      ],
    ],
  };
};
