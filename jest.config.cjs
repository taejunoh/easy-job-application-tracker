/** @type {import("jest").Config} */
const config = {
  preset: "ts-jest",
  // The HTML parser stack is ESM-only. Keep the rest of node_modules untouched.
  transform: {
    "^.+[.]js$": "ts-jest",
  },
  transformIgnorePatterns: [
    "/node_modules/(?!(domhandler|domutils|dom-serializer|domelementtype|entities|parse5|parse5-htmlparser2-tree-adapter)/)",
  ],
  testEnvironment: "node",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^server-only$": "<rootDir>/__tests__/mocks/server-only.ts",
  },
  testMatch: ["**/__tests__/**/*.test.ts"],
};

module.exports = config;
