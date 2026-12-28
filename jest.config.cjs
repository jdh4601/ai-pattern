/** Component tests opt into jsdom with a `@jest-environment jsdom` docblock. */
module.exports = {
  testMatch: ['<rootDir>/{src,electron,scripts}/**/*.test.{ts,tsx}'],
  transform: {
    '^.+\\.tsx?$': ['@swc/jest', {
      jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2023' },
      module: { type: 'commonjs' },
    }],
  },
  moduleNameMapper: { '\\.css$': 'identity-obj-proxy', '\\.svg$': '<rootDir>/test/asset-stub.cjs' },
};
