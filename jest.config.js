/** @type {import('ts-jest').JestConfigWithTsJest} **/
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transform: {
    "^.+.ts?$": ["ts-jest", { tsconfig: "tsconfig.test.json" }],
  },
  testMatch: ['**/*.test.ts'],
  // This repo lives on a non-HFS volume that sprays AppleDouble ._* files;
  // ignore them so jest never tries to parse the binary metadata as tests.
  testPathIgnorePatterns: ['/node_modules/', '/\\._'],
  coverageDirectory: './coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  verbose: true
};