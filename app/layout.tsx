import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { LocaleProvider } from "./components/locale-provider";
import { ToastProvider } from "./components/toast";
import { getCurrentDisplayLanguage } from "@/src/lib/user-preferences";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Trails",
  description: "Trail information for your community.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Suspense fallback={<LocaleProvider locale="en"><ToastProvider>{children}</ToastProvider></LocaleProvider>}>
          <LocalizedApp>{children}</LocalizedApp>
        </Suspense>
      </body>
    </html>
  );
}

async function LocalizedApp({ children }: { children: ReactNode }) {
  const locale = await getCurrentDisplayLanguage();
  return <LocaleProvider locale={locale}><ToastProvider>{children}</ToastProvider></LocaleProvider>;
}
