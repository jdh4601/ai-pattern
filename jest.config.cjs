/** Component tests opt into jsdom with a `@jest-environment jsdom` docblock. */
/** The Markdown packages ship ES modules only, so Jest has to compile them. */
const ES_MODULES = [
  'react-markdown', 'remark-', 'micromark', 'mdast-', 'hast-', 'unist-', 'estree-util-', 'vfile', 'unified', 'character-', 'is-',
  'decode-named-character-reference', 'parse-entities', 'stringify-entities', 'comma-separated-tokens', 'space-separated-tokens',
  'property-information', 'html-url-attributes', 'markdown-table', 'longest-streak', 'get-east-asian-width', '@ungap/structured-clone',
  'devlop', 'escape-string-regexp', 'zwitch', 'ccount', 'trim-lines', 'bail', 'trough',
].join('|');

module.exports = {
  testMatch: ['<rootDir>/{src,electron,scripts}/**/*.test.{ts,tsx}'],
  transform: {
    '^.+\\.m?[jt]sx?$': ['@swc/jest', {
      jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2023' },
      module: { type: 'commonjs' },
    }],
  },
  transformIgnorePatterns: [`/node_modules/(?!(?:${ES_MODULES}))`],
  moduleNameMapper: { '\\.css$': 'identity-obj-proxy', '\\.svg$': '<rootDir>/test/asset-stub.cjs' },
};
