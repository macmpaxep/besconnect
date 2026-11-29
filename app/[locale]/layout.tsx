import "../globals.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";
import Nav from "../../components/Nav";
import { getDict, isLocale, locales } from "../../lib/i18n";
import { SITE } from "../../lib/seo";

const ui = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-ui", display: "swap" });
const serif = Source_Serif_4({ subsets: ["latin", "cyrillic"], variable: "--font-serif", display: "swap", axes: ["opsz"] });

type P = { children: React.ReactNode; params: Promise<{ locale: string }> };
export const generateStaticParams = () => locales.map(locale => ({ locale }));
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params; if (!isLocale(locale)) return {};
  const t = getDict(locale);
  return {
    title: { default: t.siteTitle, template: "%s · BESconnect" }, description: t.siteDesc,
    metadataBase: new URL(SITE),
    icons: {
      icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
    },
    openGraph: {
      type: "website", siteName: "BESconnect", locale: locale === "ru" ? "ru_RU" : "en_US", alternateLocale: locale === "ru" ? ["en_US"] : ["ru_RU"],
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "BESconnect — Worldwide Business Connector" }],
    },
    twitter: { card: "summary_large_image", images: ["/og.png"] },
  };
}

export default async function RootLayout({ children, params }: P) {
  const { locale } = await params; if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  return (
    <html lang={t.htmlLang} className={`${ui.variable} ${serif.variable}`}>
      <body>
        <header className="hdr"><div className="page hdr-in">
          <Link href={`/${locale}`} className="logo" aria-label={t.logoLabel}><img className="logo-mark" src="/brand/logo-mark.svg" alt="" width="38" height="38" /><img className="logo-lock" src="/brand/logo-lockup.svg" alt="" width="196" height="38" /><img className="logo-word" src="/brand/logo-wordmark.svg" alt="" width="121" height="12" /></Link>
          <Nav locale={locale} labels={t.nav} />
        </div></header>
        <main className="page">{children}</main>
        <footer className="ftr"><div className="page">
          <p>{t.footerData} <a href="https://www.wikidata.org">Wikidata</a> (CC0), <a href="https://www.wikipedia.org">Wikipedia</a> (CC BY-SA).</p>
          <p>{t.footerNews}</p>
        </div></footer>
      </body>
    </html>
  );
}
