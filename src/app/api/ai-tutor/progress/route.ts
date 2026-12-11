import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { readTutorProgress } from "@/lib/ai-tutor/session";

export async function GET() {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  return tutorJson(await readTutorProgress(actor.actor.userId));
}
