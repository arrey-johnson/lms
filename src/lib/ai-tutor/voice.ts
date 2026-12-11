export type ListedVoice = {
  name: string;
  lang: string;
};

const FEMALE = /female|zira|hortense|ezinne|asilia|leah|imani|zuri|ayanda|adri|denise|vivienne/i;
const MALE = /\bmale\b|david|abeo|luke|chilemba|george|mark/i;
const AFRICAN_LOCALE = /^(en-za|en-ng|en-ke|en-gh|en-tz|af-za|sw-ke|sw-tz)/i;

export function chooseTutorVoice(voices: readonly ListedVoice[], language: "en" | "fr"): ListedVoice | null {
  let best: ListedVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const blob = `${voice.name} ${voice.lang}`;
    const lang = voice.lang.toLowerCase();
    const female = FEMALE.test(blob) && !MALE.test(voice.name);
    let score = 0;
    if (female) score += 50;
    if (MALE.test(voice.name) && !female) score -= 40;
    if (lang.startsWith(language)) score += 30;
    if (AFRICAN_LOCALE.test(lang) && lang.startsWith(language)) score += 80;
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  return best;
}
