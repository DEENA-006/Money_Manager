import nextConfig from "eslint-config-next";

const eslintConfig = [
  ...nextConfig,
  {
    ignores: ["supabase/**", "design-system/**"],
  },
];

export default eslintConfig;
