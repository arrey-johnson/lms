import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { readTutorSession } from "@/lib/ai-tutor/session";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const { id } = await params;
  return tutorJson(await readTutorSession(actor.actor, id));
}
