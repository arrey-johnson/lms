export type SpokenLesson = {
  audioBase64: string;
  contentType: string;
  starts: number[];
};

const cache = new Map<string, SpokenLesson>();

export async function speakLesson(text: string, language: "en" | "fr"): Promise<SpokenLesson> {
  const spoken = text.replace(/\s+/g, " ").trim().slice(0, 1800);
  const key = `${language}:${spoken}`;
  const saved = cache.get(key);
  if (saved) return saved;

  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) throw new Error("missing key");

  const response = await fetch("https://api.x.ai/v1/tts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: spoken,
      voice_id: "luna",
      language,
      with_timestamps: true,
      text_normalization: true,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`tts ${response.status}`);

  const payload = (await response.json()) as {
    audio?: string;
    content_type?: string;
    audio_timestamps?: { graph_times?: number[][] };
  };
  const starts = (payload.audio_timestamps?.graph_times ?? []).map((pair) => (Array.isArray(pair) ? Number(pair[0]) || 0 : 0));
  const spokenLesson: SpokenLesson = {
    audioBase64: payload.audio ?? "",
    contentType: payload.content_type || "audio/mpeg",
    starts,
  };
  if (!spokenLesson.audioBase64) throw new Error("empty audio");

  cache.set(key, spokenLesson);
  if (cache.size > 12) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return spokenLesson;
}
