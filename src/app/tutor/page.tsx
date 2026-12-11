import type { Metadata } from "next";
import { requireStudent } from "@/lib/auth";
import { Classroom } from "@/components/tutor/classroom";
import { ClassroomShell } from "@/components/tutor/classroom-shell";
import { privateRobots } from "@/lib/seo";

export const metadata: Metadata = privateRobots;

export default async function TutorPage() {
  await requireStudent();
  return (
    <ClassroomShell>
      <Classroom />
    </ClassroomShell>
  );
}
