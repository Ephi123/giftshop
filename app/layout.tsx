import type { Metadata } from "next";
import "./globals.css";
import "./theme-dark.css";
import Providers from "./providers";
import TelegramMiniApp from "./components/TelegramMiniApp";
import NativeApp from "./components/NativeApp";
import { themeBootScript } from "./lib/i18n";
import { getLang, getTranslator } from "./lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return {
    title: t("Mesob (መሶብ) — gifts made personal"),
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
      <body><Providers lang={lang}><TelegramMiniApp /><NativeApp />{children}</Providers></body>
    </html>
  );
}
