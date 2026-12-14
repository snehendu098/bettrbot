import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useState } from "react";

import { api, type Post } from "@/lib/api";
import { POSTS_POLL_MS } from "@/lib/config";

export function usePosts(isEnabled: boolean): Post[] {
  const { getAccessToken } = usePrivy();
  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    if (!isEnabled) return;
    const load = () => api.listPosts(getAccessToken).then(setPosts).catch(() => {});
    load();
    const interval = setInterval(load, POSTS_POLL_MS);
    return () => clearInterval(interval);
  }, [isEnabled, getAccessToken]);

  return isEnabled ? posts : [];
}
