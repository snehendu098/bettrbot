import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";

import { AppSidebar } from "@/components/app-sidebar";
import { Logo } from "@/components/logo";
import { SmoothScroll } from "@/components/smooth-scroll";
import { ThemeProvider } from "@/components/theme-provider";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://docs.bettrbot.xyz"),
  title: { default: "bettr Docs", template: "%s · bettr Docs" },
  description: "Trade Solana from your X timeline by tagging @bettrbot0. Commands, limits and safety.",
};

/** Phones only: the sidebar is a sheet, so the page needs its own bar to open it. */
function MobileBar() {
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur md:hidden">
      <Link href="/" aria-label="bettr docs home">
        <Logo size={22} />
      </Link>
      <SidebarTrigger />
    </header>
  );
}

/** Desktop panel: content fades into the frame at both edges. Sits outside the scroller and clear of the scrollbar. */
function ScrollFades() {
  const fade = "pointer-events-none absolute inset-x-0 right-3 z-10 hidden h-16 from-background to-transparent md:block";
  return (
    <>
      <div aria-hidden className={`${fade} top-0 bg-linear-to-b`} />
      <div aria-hidden className={`${fade} bottom-0 bg-linear-to-t`} />
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider>
            <SidebarProvider style={{ "--sidebar-width": "18rem" } as React.CSSProperties}>
              <AppSidebar />
              {/* Desktop: a fixed-height frame; SmoothScroll inside it scrolls, so the scrollbar stays in the rounded panel. */}
              <SidebarInset className="md:h-[calc(100svh-1rem)] md:overflow-hidden md:border">
                <MobileBar />
                <SmoothScroll>{children}</SmoothScroll>
                <ScrollFades />
              </SidebarInset>
            </SidebarProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
