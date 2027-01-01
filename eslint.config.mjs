import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: [".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts", ".test-dist/**"],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // eslint-plugin-react-hooks v7 enables React Compiler rules with false positives
      // on ref maps (Object.keys(fieldRefs)) and async useEffect loaders.
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["src/lib/**/*.ts"],
    rules: {
      complexity: ["error", 30],
      "no-console": "error",
    },
  },
];

export default eslintConfig;
