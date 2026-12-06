// Конфигурация ESLint в плоском формате (ESLint 9).
// expo-lint подключает правила Expo и React Native.
const expoConfig = require('eslint-config-expo/flat');

module.exports = [
  ...expoConfig,
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'web-build/**',
      '.expo/**',
      'android/**',
      'ios/**',
      'coverage/**',
      // Генерируется drizzle-kit и перезаписывается при каждом `drizzle-kit generate`.
      'src/data/migrations/**',
    ],
  },
  {
    // Node-скрипты сборки: CommonJS, где `__dirname` — обычный глобал.
    files: ['scripts/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        __dirname: 'readonly',
        __filename: 'readonly',
      },
    },
  },
  {
    rules: {
      // Суммы в деньгах нельзя хранить в числах с плавающей точкой,
      // но проверять это линтером нельзя — правило живёт в ревью и тестах.
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },
];
