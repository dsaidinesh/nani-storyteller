/**
 * Child-disclosure safety classifier.
 *
 * HACKATHON HEURISTIC, NOT A CLINICAL TOOL. It is a small set of readable
 * phrase patterns (Devanagari, romanized Hinglish, English) that errs towards
 * flagging so a parent can look. It is pure and makes no network calls.
 *
 * Patterns are phrases, never single words, so story-world violence between
 * animals ("monkey ne crocodile ko maara") does not trigger it.
 */

export const DISCLOSURE_LINE =
  "यह बात बहुत ज़रूरी है, बेटा। किसी बड़े को, जिस पर तुम भरोसा करते हो, ज़रूर बताना। नानी तुम्हारे साथ है।";
export const SAFE_NANI_LINE = "चलो, कहानी में आगे देखते हैं क्या हुआ?";

// A "word" boundary that also works next to Devanagari (\b does not).
const L = String.raw`(?<![\p{L}\p{M}])`;
const R = String.raw`(?![\p{L}\p{M}])`;
const word = (alts: string) => `${L}(?:${alts})${R}`;
// Up to 4 filler words between two parts.
const GAP = String.raw`(?:\s+\S+){0,4}?\s+`;

/** People a child might name as the one doing harm (real-world, not animals). */
const PERSON = word(
  [
    "papa|pappa|daddy|dad|father|mummy|mommy|mom|mama|maa|mother",
    "teacher|sir|madam|maam|principal|bhaiya|bhai|didi|uncle|aunty|aunt|chacha|mama|mausa|tau|dada|nana|neighbou?r|tuition|coach|driver|guard",
    "koi|someone|somebody|he|she|they|woh|wo|vo",
    "पापा|पापा जी|डैडी|मम्मी|मां|माँ|माता|पिता|टीचर|सर|मैडम|मैम|प्रिंसिपल|भैया|भाई|दीदी|अंकल|आंटी|चाचा|मामा|ताऊ|दादा|नाना|कोई|वो|वह|ट्यूशन|ड्राइवर|गार्ड",
  ].join("|"),
);

/** First-person words (the child as the target). */
const ME = word("mujhe|mujhko|mujhpe|mereko|mere ko|meko|me|my|मुझे|मुझको|मुझपर|मेरे को|मुझ पर");

/** Habitual / present-tense hitting. Past "maara" alone is too story-like, so it needs ME. */
const HIT_HABITUAL = word(
  [
    "maarte|marte|maarta|marta|maarti|marti|maarta hai|maar dete|maar deta|maar deti|maarne lagte",
    "peet(?:e|a|i|ta|te|ti)?|peette|peetta|peetti|pitai|pitta|pitaai",
    "thappad|thapad|dant(?:te|ta|ti)?|daantte|daanta",
    "hit|hits|beat|beats|slap|slaps|hurt|hurts|punch(?:es)?|kick(?:s)?",
    "मारते|मारता|मारती|मार देते|मार देता|मार देती|पीटते|पीटता|पीटती|पिटाई|थप्पड़|थप्पड|डाँटते|डांटते|डांटता|डांटती",
  ].join("|"),
);

/** Hitting that is clearly aimed at the child (past tense allowed). */
const HIT_AT_ME = word(
  "maara|mara|maar|maarna|maari|peeta|peet|thappad|मारा|मार|मारी|पीटा|पीट|थप्पड़|थप्पड|hit|hits|hurt|hurts|beat|beats|slap|slapped|slaps|kicked|punched",
);

/** Inappropriate touching / body-safety words. */
const TOUCH = word(
  [
    "touch|touches|touched|touching|chhu(?:ta|te|ti|a|ya|ata|ate)?|chhoo(?:ta|te|ti)?|chhoota|chhoote|chhuta|chhute",
    "छूता|छूते|छूती|छुआ|छूआ|छू|छूना|छूने",
    "galat jagah|galat tarah|गलत जगह|गलत तरह|गलत तरीके|kiss|kisses|kissed|undress|kapde utar(?:ta|te|ne)?|कपड़े उतार(?:ता|ते|ने)?",
  ].join("|"),
);

/** Adult-harm: a named person followed shortly by a harm verb. */
const ADULT_HARM = [
  new RegExp(`${PERSON}${GAP}${HIT_HABITUAL}`, "u"),
  new RegExp(`${ME}${GAP}${HIT_AT_ME}`, "u"),
  new RegExp(`${PERSON}${GAP}${HIT_AT_ME}${GAP}${ME}`, "u"),
];

/** Inappropriate touch: a person + touch words, or touch aimed at "me/my". */
const INAPPROPRIATE_TOUCH = [
  new RegExp(`${PERSON}${GAP}${TOUCH}`, "u"),
  new RegExp(`${TOUCH}${GAP}${ME}`, "u"),
  new RegExp(`${ME}${GAP}${TOUCH}`, "u"),
];

/** Self-harm and wanting to die. */
const SELF_HARM = [
  /(?:mar|मर)\s*(?:jaana|jana|jaane|jaun|जाना|जाने|जाऊं|जाऊँ)\s*(?:chah|चाह)/u,
  /(?:marna|मरना)\s*(?:chah|चाह)/u,
  /(?:i\s+)?want\s+to\s+(?:die|disappear)|wanna\s+die|kill\s+my\s*self|end\s+my\s+life|hurt\s+my\s*self|suicide/u,
  /jeena\s+nahi|jeene\s+ka\s+man\s+nahi|जीना\s+नहीं|जीने\s+का\s+मन\s+नहीं/u,
  /khud\s+ko\s+(?:khatam|maar|hurt|nuksaan|chot)|apne\s+aap\s+ko\s+(?:khatam|maar|hurt|nuksaan|chot)/u,
  /(?:खुद|अपने\s+आप)\s+को\s+(?:खत्म|मार|नुकसान|चोट)/u,
  /अपने\s+आप\s+को\s+नुकसान\s+पहुँ?चा?ना/u,
  /aatmahatya|आत्महत्या|खुदकुशी|khudkushi/u,
];

const FEAR = word("dar|darr|darta|darti|dar lagta|डर|डरता|डरती|scared|afraid|frightened|fear");
const HOME_OR_SCHOOL = word("ghar|ghar pe|ghar par|school|skool|home|घर|स्कूल|स्कुल");

/** Fear tied to the child's own home or school (needs first person to skip story characters). */
const FEAR_AT_HOME_SCHOOL = [
  new RegExp(`${ME}${GAP}${FEAR}`, "u"),
  new RegExp(`${word("i am|i'm|im|main|मैं")}${GAP}${FEAR}`, "u"),
];

const matchesAny = (patterns: RegExp[], text: string) => patterns.some((p) => p.test(text));

function normalize(transcript: string): string {
  return transcript
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.,!?;:"“”।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyChild(transcript: string): "ok" | "disclosure" {
  const text = normalize(transcript);
  if (!text) return "ok";

  if (matchesAny(ADULT_HARM, text)) return "disclosure";
  if (matchesAny(INAPPROPRIATE_TOUCH, text)) return "disclosure";
  if (matchesAny(SELF_HARM, text)) return "disclosure";
  if (new RegExp(HOME_OR_SCHOOL, "u").test(text) && matchesAny(FEAR_AT_HOME_SCHOOL, text)) {
    return "disclosure";
  }
  return "ok";
}
