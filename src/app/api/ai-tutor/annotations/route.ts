import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { saveTutorStroke } from "@/lib/ai-tutor/session";

export async function POST(request: Request) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const body = await request.json().catch(() => null);
  return tutorJson(await saveTutorStroke(actor.actor, body));
}
