import { getCurrentProfile } from "@/lib/auth";
import type { TutorResult } from "./session";

export function tutorJson<T>(result: TutorResult<T>) {
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result.data);
}

export async function tutorActor() {
  const { profile, userId } = await getCurrentProfile();
  if (!userId || !profile || profile.disabled) {
    return { ok: false as const, response: Response.json({ error: "Sign in required." }, { status: 401 }) };
  }
  return { ok: true as const, actor: { userId, role: profile.role } };
}
