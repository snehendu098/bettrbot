import { DocArticle } from "@/components/docs/doc-article";
import { findPage } from "@/lib/docs/navigation";

export default function OverviewPage() {
  return <DocArticle page={findPage("")!} />;
}
