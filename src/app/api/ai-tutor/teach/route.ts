import { z } from "zod";
import { tutorActor, tutorJson } from "@/lib/ai-tutor/http";
import { continueTutorSession } from "@/lib/ai-tutor/session";

export const maxDuration = 300;

const bodySchema = z.object({
  sessionId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
});

export async function POST(request: Request) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: "Session not found." }, { status: 400 });
  }
  return tutorJson(await continueTutorSession(actor.actor, body.data.sessionId));
}
