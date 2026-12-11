import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { readBoard } from "@/lib/ai-tutor/session";

export async function GET(request: Request) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("sessionId") ?? "";
  const indexParam = url.searchParams.get("segmentIndex");
  const segmentIndex = indexParam === null || indexParam === "" ? undefined : Number(indexParam);
  if (segmentIndex !== undefined && !Number.isInteger(segmentIndex)) {
    return Response.json({ error: "That section is not in this lesson." }, { status: 400 });
  }
  return tutorJson(await readBoard(actor.actor, sessionId, segmentIndex));
}
