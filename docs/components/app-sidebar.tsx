"use client";

import { ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { CoinGeckoAttribution } from "@/components/coingecko-attribution";
import { SearchDialog } from "@/components/docs/search-dialog";
import { SoonBadge } from "@/components/docs/soon-badge";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { type DocGroup, DOC_GROUPS, docHref } from "@/lib/docs/navigation";
import { APP_URL, BOT_HANDLE, BOT_URL } from "@/lib/site";

const LINKS = [
  { label: "Open the app", href: APP_URL },
  { label: `@${BOT_HANDLE} on X`, href: BOT_URL },
];

function NavGroup({ group, pathname }: { group: DocGroup; pathname: string }) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarGroup>
      {group.title && <SidebarGroupLabel>{group.title}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {group.pages.map((page) => (
            <SidebarMenuItem key={page.slug}>
              <SidebarMenuButton
                isActive={pathname === docHref(page)}
                render={<Link href={docHref(page)} onClick={() => setOpenMobile(false)} />}
                className="h-9 text-[15px] text-muted-foreground data-active:text-foreground"
              >
                <span>{page.title}</span>
                {page.soon && <SoonBadge />}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <Button
      variant="outline"
      size="lg"
      onClick={onOpen}
      className="h-10 w-full justify-start gap-2 bg-background font-normal text-muted-foreground"
    >
      <Search data-icon="inline-start" />
      Search
      <KbdGroup className="ml-auto">
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
    </Button>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const [isSearchOpen, setSearchOpen] = useState(false);

  const openSearch = () => {
    setOpenMobile(false);
    setSearchOpen(true);
  };

  return (
    <>
      <Sidebar variant="inset">
        <SidebarHeader className="gap-4 p-3">
          <div className="flex items-center justify-between pl-1">
            <Link href="/" aria-label="bettr docs home">
              <Logo />
            </Link>
            <SidebarTrigger className="text-muted-foreground" />
          </div>
          <SearchTrigger onOpen={openSearch} />
        </SidebarHeader>
        <SidebarContent className="px-1">
          {DOC_GROUPS.map((group) => (
            <NavGroup key={group.title} group={group} pathname={pathname} />
          ))}
        </SidebarContent>
        <SidebarFooter className="gap-3 p-3">
          <CoinGeckoAttribution />
          <div className="flex items-end justify-between">
            <nav className="flex flex-col gap-1 text-sm">
              {LINKS.map(({ label, href }) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  {label}
                  <ArrowUpRight className="size-3.5" aria-hidden />
                </a>
              ))}
            </nav>
            <ThemeToggle />
          </div>
        </SidebarFooter>
      </Sidebar>
      {/* Outside the sidebar: on phones the sidebar is an unmounted sheet, and ⌘K must still work. */}
      <SearchDialog open={isSearchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}
