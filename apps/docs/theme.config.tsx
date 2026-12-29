import React from "react";
import { useRouter } from "next/router";
import { DocsThemeConfig, useConfig } from "nextra-theme-docs";
import { Logo } from "./components/logo";

const DEFAULT_DESCRIPTION =
  "FuchsiaJS is a TypeScript Node.js backend framework built for AI to write.";

const config: DocsThemeConfig = {
  logo: <Logo className="fuchsia-nav-logo" />,
  logoLink: "/",
  banner: {
    // The browser remembers under this key that a reader dismissed the notice.
    key: "unreleased-notice",
    text: "FuchsiaJS is currently unreleased.",
  },
  project: {
    link: "https://github.com/seppwc/fuchsia",
  },
  chat: {
    icon: null,
  },
  sidebar: {
    autoCollapse: true,
    toggleButton: true,
  },
  docsRepositoryBase: "https://github.com/seppwc/fuchsia/tree/main/apps/docs",
  footer: {
    text: (
      <span>
        MIT {new Date().getFullYear()} ©{" "}
        <a href="https://github.com/seppwc/fuchsia" target="_blank">
          FuchsiaJS
        </a>
        .
      </span>
    ),
  },
  useNextSeoProps() {
    const { asPath } = useRouter();
    if (asPath === "/" || asPath === "/docs" || asPath === "/docs/") {
      return {
        titleTemplate: "%s",
      };
    }
    return {
      titleTemplate: "%s - FuchsiaJS",
    };
  },
  head() {
    const { frontMatter } = useConfig();
    const { basePath } = useRouter();
    const description = frontMatter.description || DEFAULT_DESCRIPTION;

    return (
      <>
        <meta name="msapplication-TileColor" content="#F01EDC" />
        <meta httpEquiv="Content-Language" content="en" />
        {!frontMatter.description && (
          <meta name="description" content={description} />
        )}
        <meta name="twitter:card" content="summary" />
        <meta property="og:description" content={description} />
        <meta name="apple-mobile-web-app-title" content="FuchsiaJS" />
        <link
          rel="icon"
          type="image/svg+xml"
          href={`${basePath}/favicon.svg`}
        />
      </>
    );
  },
  primaryHue: { light: 312, dark: 312 },
  primarySaturation: { light: 85, dark: 95 },
};

export default config;
