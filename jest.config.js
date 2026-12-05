/**
 * Тесты домена запускаются без эмулятора, поэтому используем обычное
 * окружение Node. Это главный аргумент за то, чтобы вся финансовая логика
 * жила в src/domain и не зависела от React и от базы данных.
 */
module.exports = {
    preset: 'jest-expo',
    testEnvironment: 'node',
    setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
    testMatch: [
        '<rootDir>/src/**/__tests__/**/*.test.ts',
        '<rootDir>/src/**/*.test.ts',
    ],
    collectCoverageFrom: [
        'src/domain/**/*.ts',
        '!src/domain/**/*.d.ts',
    ],
    coverageThreshold: {
        global: {
            branches: 70,
            functions: 80,
            lines: 80,
            statements: 80,
        },
    },
    moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
    },
    transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|date-fns)',
    ],
};
