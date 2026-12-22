import { useEffect } from "react";
import { useRouter } from "next/router";
import Head from "next/head";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    void router.replace("/docs");
  }, [router]);

  return (
    <Head>
      <title>FuchsiaJS</title>
      <meta name="description" content="FuchsiaJS — A Node.js backend framework." />
      <meta property="og:title" content="FuchsiaJS" />
      <meta
        property="og:description"
        content="FuchsiaJS — A Node.js backend framework."
      />
      <meta name="twitter:card" content="summary" />
      <meta name="apple-mobile-web-app-title" content="FuchsiaJS" />
      <link
        rel="icon"
        type="image/svg+xml"
        href={`${router.basePath}/favicon.svg`}
      />
      <meta httpEquiv="refresh" content={`0;url=${router.basePath}/docs`} />
    </Head>
  );
}
