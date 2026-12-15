"use client";

import { Menu } from "@base-ui/react/menu";
import { Bot, ChevronDown, Copy, ExternalLink, LogOut, SlidersHorizontal, User } from "lucide-react";

import { cn } from "cn";

import { Avatar } from "@/components/avatar";
import { ThemeToggle } from "@/components/theme-toggle";

type Props = {
  username: string;
  avatar?: string | null;
  wallet?: string;
  onLogout: () => void;
  onEditRules?: () => void;
  botOn?: boolean;
  onEditBot?: () => void;
};

const item =
  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground outline-none cursor-pointer data-highlighted:bg-muted data-highlighted:text-foreground [&_svg]:size-4";

export function AccountMenu({ username, avatar, wallet, onLogout, onEditRules, botOn, onEditBot }: Props) {
  return (
    <Menu.Root>
      <Menu.Trigger className="flex items-center gap-2 rounded-full bg-primary text-primary-foreground p-1 pr-3 hover:bg-primary/90 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <Avatar name={username} src={avatar} size={30} />
        <span className="text-sm font-medium">@{username}</span>
        <ChevronDown className="size-4 opacity-70" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-50">
          <Menu.Popup className="w-72 rounded-2xl border bg-popover text-popover-foreground p-2 shadow-xl origin-(--transform-origin) transition-[opacity,scale] data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95">
            <Menu.LinkItem href={`https://x.com/${username}`} target="_blank" rel="noreferrer" className={item}>
              <User />
              <span className="text-foreground">Profile</span>
              <span className="ml-auto font-normal">@{username}</span>
              <ExternalLink />
            </Menu.LinkItem>
            {wallet && (
              <Menu.Item className={item} onClick={() => navigator.clipboard.writeText(wallet)}>
                <Copy />
                Copy wallet address
              </Menu.Item>
            )}
            {onEditRules && (
              <Menu.Item className={item} onClick={onEditRules}>
                <SlidersHorizontal />
                Trading rules
              </Menu.Item>
            )}
            {onEditBot && (
              <Menu.Item className={item} onClick={onEditBot}>
                <Bot />
                Bettr bot
                <span className={cn("ml-auto text-xs font-normal", botOn ? "text-gain" : "text-muted-foreground")}>{botOn ? "On" : "Off"}</span>
              </Menu.Item>
            )}
            <div className="flex items-center justify-between px-3 py-1.5 text-sm font-medium text-muted-foreground">
              Theme
              <ThemeToggle />
            </div>
            <Menu.Item className={item} onClick={onLogout}>
              <LogOut />
              Sign out
            </Menu.Item>

            <Menu.Separator className="my-2 -mx-2 h-px bg-border" />
            <p className="px-3 pb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Account</p>
            <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
              <Avatar name={username} src={avatar} size={40} />
              <div className="min-w-0">
                <p className="font-semibold">@{username}</p>
                <p className="text-xs text-muted-foreground font-mono truncate">
                  {wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-6)}` : "Creating wallet…"}
                </p>
              </div>
            </div>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
