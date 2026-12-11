import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { PRODUCT_MANAGEMENT_COURSE } from "../src/content/product-management.ts";

function envValue(name) {
  const text = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const line = text.split(/\r?\n/).find((entry) => entry.startsWith(`${name}=`));
  if (!line) throw new Error(`Missing ${name}`);
  return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}

const db = createClient(envValue("NEXT_PUBLIC_SUPABASE_URL"), envValue("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
});

const course = PRODUCT_MANAGEMENT_COURSE;
const existing = await db.from("courses").select("id, title").eq("title", course.title).maybeSingle();
if (existing.error) throw new Error(existing.error.message);

let courseId = existing.data?.id;
if (courseId) {
  const updated = await db
    .from("courses")
    .update({ description: course.description, price_cents: course.priceCents })
    .eq("id", courseId);
  if (updated.error) throw new Error(updated.error.message);
  const removed = await db.from("modules").delete().eq("course_id", courseId);
  if (removed.error) throw new Error(removed.error.message);
} else {
  const created = await db
    .from("courses")
    .insert({ title: course.title, description: course.description, price_cents: course.priceCents })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message || "Could not create the course.");
  courseId = created.data.id;
}
for (const [index, lesson] of course.lessons.entries()) {
  const moduleRow = await db
    .from("modules")
    .insert({
      course_id: courseId,
      title: lesson.title,
      description: lesson.description,
      order_index: index,
    })
    .select("id")
    .single();
  if (moduleRow.error || !moduleRow.data) throw new Error(moduleRow.error?.message || "Could not create a lesson.");
  const notes = lesson.notes.map((note, noteIndex) => ({
    module_id: moduleRow.data.id,
    title: note.title,
    body: note.body,
    order_index: noteIndex,
  }));
  const slides = await db.from("slides").insert(notes);
  if (slides.error) throw new Error(slides.error.message);
}

console.log(`Created ${courseId} with ${course.lessons.length} lessons`);
