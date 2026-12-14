"use client";

import { useLogin, useLogout } from "@privy-io/react-auth";

import { MentionList } from "@/components/mention-list";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/hooks/use-account";
import { usePosts } from "@/hooks/use-posts";

export default function Home() {
  const { isReady, isAuthenticated, account } = useAccount();
  const { login } = useLogin();
  const { logout } = useLogout();
  const posts = usePosts(account !== null);

  if (!isReady) return null;

  if (!isAuthenticated) {
    return (
      <div className="w-full flex-1 flex items-center justify-center">
        <Button onClick={() => login()}>Log in with X</Button>
      </div>
    );
  }

  if (!account) return null;

  return (
    <div className="w-full max-w-xl mx-auto p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <p>
            Connected as <b>@{account.x_username}</b>
          </p>
          <p className="text-xs text-muted-foreground font-mono">{account.wallet_address ?? "Creating wallet…"}</p>
        </div>
        <Button variant="outline" onClick={logout}>
          Log out
        </Button>
      </div>
      <MentionList posts={posts} username={account.x_username} />
    </div>
  );
}
