"use client";

import { Check, Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useFollows } from "@/hooks/use-follows";

/** Follow / Following (click again to unfollow). Server errors (e.g. the 50-wallet cap) show below. */
export function FollowToggle({ address }: { address: string }) {
  const { isFollowing, follow, unfollow, loading } = useFollows();
  const [error, setError] = useState<string | null>(null);
  const on = isFollowing(address);
  const toggle = async () => {
    setError(null);
    try {
      await (on ? unfollow(address) : follow(address));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update");
    }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant={on ? "outline" : "default"}
        aria-pressed={on}
        disabled={loading}
        onClick={toggle}
        className="cursor-pointer rounded-full"
        title={on ? "Unfollow" : undefined}
      >
        {on ? <Check /> : <Plus />}
        {on ? "Following" : "Follow"}
      </Button>
      {error && (
        <p role="alert" className="max-w-48 text-right text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
