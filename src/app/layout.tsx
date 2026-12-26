import type { Metadata, Viewport } from "next";
import { Hind_Siliguri, Oswald, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./sport-buttons.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Drawers } from "@/components/layout/Drawers";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { ClientProviders } from "@/components/ClientProviders";
import { OrganizationSchema } from "@/components/seo/OrganizationSchema";
import { Pixels } from "@/components/seo/Pixels";
import { ChatWidget } from "@/components/seo/ChatWidget";
import { WebMcp } from "@/components/seo/WebMcp";
import { getServerUrl, SHARE_IMAGE } from "@/lib/config";
import { SiteChrome } from "@/components/layout/SiteChrome";
import { FileDropBridge } from "@/components/FileDropBridge";
import { NavProgress } from "@/components/layout/NavProgress";
import { Suspense } from "react";
import { PREFERENCES_SCRIPT } from "@/lib/theme";
import { getStoreContact } from "@/lib/store-contact-server";
import { StoreContactProvider } from "@/components/contact/StoreContact";

/*
 * Fonts are downloaded at build time and served from our own domain. Not
 * preloaded: text shows in the phone's own font first, and the page's code and
 * pictures are not held up behind font files. Each Bangla weight is about
 * 70 KB, so only two are loaded: 500 shows as 400, 600 as 700.
 */
const hind = Hind_Siliguri({ weight: ["400", "700"], subsets: ["bengali", "latin"], display: "swap", preload: false, variable: "--nf-hind" });
const oswald = Oswald({ subsets: ["latin"], display: "swap", preload: false, variable: "--nf-oswald" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--nf-jakarta" });

const fontSans = `font-sans ${hind.variable} ${oswald.variable} ${jakarta.variable}`;

export const metadata: Metadata = {
  title: {
    default: "Arts Sports | Custom jerseys, sportswear and gear",
    template: "%s | Arts Sports",
  },
  description:
    "Custom team jerseys with names, numbers and logo from 1 piece, plus jerseys, sportswear and sports gear. Delivery all over Bangladesh, cash on delivery.",
  keywords: ["Arts Sports", "custom jersey", "team jersey", "sports jersey", "football", "cricket", "badminton", "sports gear", "Bangladesh"],
  authors: [{ name: "Arts Sports" }],
  creator: "Arts Sports",
  publisher: "Arts Sports",
  formatDetection: {
    email: false,
    telephone: false,
    address: false,
  },
  // One origin, from getServerUrl(). This was a literal that disagreed with
  // NEXT_PUBLIC_SITE_URL, so canonical tags and Open Graph URLs could name a
  // different domain than the sitemap and split the site's search signals.
  metadataBase: new URL(getServerUrl()),
  // No canonical here: every page would inherit it and point at the home page.
  openGraph: {
    type: "website",
    locale: "bn_BD",
    url: getServerUrl(),
    siteName: "Arts Sports",
    title: "Arts Sports | Custom jerseys, sportswear and gear",
    description:
      "Custom team jerseys with names, numbers and logo from 1 piece, plus jerseys, sportswear and sports gear. Delivery all over Bangladesh, cash on delivery.",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "Arts Sports",
        type: "image/jpeg",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Arts Sports | Custom jerseys, sportswear and gear",
    description:
      "Custom team jerseys with names, numbers and logo from 1 piece, plus jerseys, sportswear and sports gear. Delivery all over Bangladesh, cash on delivery.",
    images: [SHARE_IMAGE],
  },
  // SITE_NOINDEX=1 = the testing site: never in search results.
  robots: process.env.SITE_NOINDEX === "1" ? { index: false, follow: false } : {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  // Site ownership checks: Google Search Console, Yandex, Bing Webmaster
  // Tools, Naver, Pinterest (rich pins, catalog) and Meta (domain for the pixel).
  // Each tag is added only when its env value is set.
  verification: {
    google: process.env.GOOGLE_VERIFICATION_TOKEN,
    // Public. It used to sit in the Tag Manager container, which no longer loads.
    yandex: process.env.YANDEX_VERIFICATION_TOKEN || "56dbffdddd063336",
    other: Object.fromEntries(
      [
        ["msvalidate.01", process.env.BING_VERIFICATION_TOKEN],
        ["naver-site-verification", process.env.NAVER_VERIFICATION_TOKEN],
        // Public, like the Yandex one: the Pinterest account "Arts Sports".
        ["p:domain_verify", process.env.PINTEREST_DOMAIN_VERIFY || "d89d5efe55f848b1e5f1c2184e09be9c"],
        ["facebook-domain-verification", process.env.FACEBOOK_DOMAIN_VERIFICATION],
      ].filter((e): e is [string, string] => Boolean(e[1]?.trim()))
    ),
  },
  icons: {
    // Made from the round "A" logo (2026-12-03). All files live in public/;
    // src/app/favicon.ico is the same file for Next's /favicon.ico route.
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#091523" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  maximumScale: 5,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const contact = await getStoreContact();
  return (
    // Bangla is the main language. The script below switches to the saved
    // language and theme before the first paint, which is why the html tag
    // may differ from what the server sent (suppressHydrationWarning).
    <html lang="bn" className={fontSans} suppressHydrationWarning>
      {/*
        Only plain tags with short attributes in <head>. Long inline text (the
        preferences script, the JSON-LD) is sent by Next.js as separate pieces of
        the page data; when React reached <head> before a piece was read, it
        retried <head> and lost its place in the saved HTML ("Minified React error
        #418", the whole page drawn twice; it depended on how fast the JS files
        arrived). Both scripts are first in <body> instead: still parsed and run
        before anything is painted.
      */}
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <link rel="dns-prefetch" href="https://lh3.googleusercontent.com" />
        <link rel="dns-prefetch" href="https://cdn.supabase.co" />
      </head>
      <body className="bg-surface font-body text-on-surface antialiased min-h-screen flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES_SCRIPT }} />
        <OrganizationSchema contact={contact} />
        {/* Suspense: it reads the search params, which must not hold up the page. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <StoreContactProvider value={contact}>
        <AuthProvider>
          <ClientProviders>
            <FileDropBridge />
            <Pixels />
            <ChatWidget />
            <WebMcp />
            <SiteChrome
              header={<Header />}
              footer={<Footer />}
              overlays={<Drawers />}
            >
              {children}
            </SiteChrome>
          </ClientProviders>
        </AuthProvider>
        </StoreContactProvider>
      </body>
    </html>
  );
}
