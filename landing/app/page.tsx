import type { Metadata } from "next";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { SmoothScroll } from "@/components/layout/SmoothScroll";
import { Features } from "@/components/sections/Features";
import { Hero } from "@/components/sections/Hero";
import { Markets } from "@/components/sections/Markets";
import { Stories } from "@/components/sections/Stories";
import { Venues } from "@/components/sections/Venues";
import { FadeIn } from "@/components/ui/FadeIn";
import { Hatch } from "@/components/ui/Hatch";
import shared from "@/styles/shared.module.css";

export const metadata: Metadata = {
  title: "bettr · Trade on Solana from your X timeline",
  description: "Tag @bettrbot0 with a short command. bettr trades from your own wallet, inside limits you set, with CoinGecko safety checks on every buy.",
};

export default function Home() {
  return (
    <div className={shared.page}>
      <SmoothScroll />
      <Navbar />
      <main className={shared.frame}>
        <FadeIn>
          <Hero />
        </FadeIn>
        <Hatch />
        <FadeIn>
          <Features />
        </FadeIn>
        <Hatch />
        <FadeIn>
          <Venues />
        </FadeIn>
        <Hatch />
        <FadeIn>
          <Markets />
        </FadeIn>
        <Hatch />
        <FadeIn>
          <Stories />
        </FadeIn>
        <Hatch />
      </main>
      <FadeIn>
        <Footer />
      </FadeIn>
    </div>
  );
}
