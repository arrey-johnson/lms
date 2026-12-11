import { z } from "zod";
import { tutorActor } from "@/lib/ai-tutor/http";
import { speakLesson } from "@/lib/ai-tutor/speech";

export const maxDuration = 30;

const bodySchema = z.object({
  text: z.string().trim().min(1).max(1800),
  language: z.enum(["en", "fr"]),
});

export async function POST(request: Request) {
  const actor = await tutorActor();
  if (!actor.ok) return actor.response;
  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "The tutor could not speak that section." }, { status: 400 });
  try {
    return Response.json(await speakLesson(parsed.data.text, parsed.data.language));
  } catch (error) {
    console.error("AI tutor voice:", error instanceof Error ? error.message : "failed");
    return Response.json({ error: "The tutor could not speak that section." }, { status: 502 });
  }
}
