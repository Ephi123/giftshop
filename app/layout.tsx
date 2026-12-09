import type { Metadata } from "next";
import "./globals.css";
import "./theme-dark.css";
import Providers from "./providers";
import { themeBootScript } from "./lib/i18n";
import { getLang, getTranslator } from "./lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return {
    title: t("Mesbo (መስቦ) — gifts made personal"),
    description: t("Thoughtful gifts, made even more memorable with a private video or audio message."),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getLang();
  return (
    // data-theme is set by the boot script before paint, so React may see it differ.
    <html lang={lang} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body><Providers lang={lang}>{children}</Providers></body>
    </html>
  );
}
