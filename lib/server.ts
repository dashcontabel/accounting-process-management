import "server-only";
import { postScript } from "./gateway";
import { unstable_cache } from "next/cache";
import { createHash } from "node:crypto";
export function script(action: string, data: object) {
  return postScript(
    process.env.BOARD_API_URL || "",
    process.env.BOARD_API_SECRET || "",
    action,
    data,
  );
}
const cached = unstable_cache(
  async (action: "board.read" | "kanban.read", actorSub: string, revision: string, bucket: number, namespace: string) => {
    void revision;
    void bucket;
    void namespace;
    return script(action, { actorSub, requestedAction: action });
  },
  ["board-cache-v1"],
  { revalidate: 60 },
);
export function cachedRead(action: "board.read" | "kanban.read", actorSub: string, revision: string) {
  const namespace = createHash("sha256")
    .update(process.env.BOARD_API_URL || "")
    .update("\0")
    .update(process.env.BOARD_API_SECRET || "")
    .digest("hex");
  return cached(action, actorSub, revision, Math.floor(Date.now() / 30000), namespace);
}
