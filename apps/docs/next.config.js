const remarkPackageManagerTabs = require("./package-managers/remark-package-manager-tabs");

const withNextra = require("nextra")({
  theme: "nextra-theme-docs",
  themeConfig: "./theme.config.tsx",
  mdxOptions: { remarkPlugins: [remarkPackageManagerTabs] },
});

module.exports = withNextra({
  output: "export",
  images: {
    unoptimized: true,
  },
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: ["**/node_modules/**", "**/.git/**", "**/.next/**", "**/out/**"],
      };
    }
    return config;
  },
});
