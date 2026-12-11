import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { askTutorSession } from "@/lib/ai-tutor/session";

export const maxDuration = 300;

export async function POST(request: Request) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const body = await request.json().catch(() => null);
  return tutorJson(await askTutorSession(actor.actor, body));
}
