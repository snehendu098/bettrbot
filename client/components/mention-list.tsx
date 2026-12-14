import type { Post } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";

type MentionListProps = { posts: Post[]; username: string };

export function MentionList({ posts, username }: MentionListProps) {
  if (posts.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No posts yet. Post on X tagging <b>@{BOT_USERNAME}</b> and it will show up here.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {posts.map((post) => (
        <li key={post.id} className="rounded-lg border p-3">
          <p>{post.text}</p>
          <p className="text-xs text-muted-foreground">
            {post.status}
            {post.error ? ` · ${post.error}` : ""}
          </p>
          <a
            href={`https://x.com/${username}/status/${post.tweet_id}`}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-muted-foreground hover:underline"
          >
            {post.tweeted_at ? new Date(post.tweeted_at).toLocaleString() : "View on X"}
          </a>
        </li>
      ))}
    </ul>
  );
}
