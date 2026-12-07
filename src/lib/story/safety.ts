/**
 * Child-disclosure safety classifier.
 *
 * HACKATHON HEURISTIC, NOT A CLINICAL TOOL. It is a small set of readable
 * phrase patterns (Devanagari, romanized Hinglish, English, Telugu) that errs towards
 * flagging so a parent can look. It is pure and makes no network calls.
 *
 * Patterns are phrases, never single words, so story-world violence between
 * animals ("monkey ne crocodile ko maara") does not trigger it.
 */

import type { Localized } from "@/lib/types";

/** What Nani says when a child may be disclosing harm; she then ends the story gently. */
export const DISCLOSURE_LINE: Localized = {
  en: "Thank you for telling me, my dear. This is very important. Please tell a grown-up you trust. Nani is with you.",
  hi: "यह बात बहुत ज़रूरी है, बेटा। किसी बड़े को, जिस पर तुम भरोसा करते हो, ज़रूर बताना। नानी तुम्हारे साथ है।",
};
/** Said instead of a Gemini line that failed the safety check, before the scripted telling. */
export const SAFE_NANI_LINE: Localized = {
  en: "Let us see what happens next in our story.",
  hi: "चलो, कहानी में आगे देखते हैं क्या हुआ।",
};

// A "word" boundary that also works next to Devanagari (\b does not).
const L = String.raw`(?<![\p{L}\p{M}])`;
const R = String.raw`(?![\p{L}\p{M}])`;
const word = (alts: string) => `${L}(?:${alts})${R}`;
// Up to 4 filler words between two parts.
const GAP = String.raw`(?:\s+\S+){0,4}?\s+`;

/** Named people a child might say is harming them (real-world, never animals). */
const NAMED_PERSON = word(
  [
    "papa|pappa|daddy|dad|father|mummy|mommy|mom|mama|maa|mother",
    "teacher|sir|madam|maam|principal|bhaiya|bhai|didi|uncle|aunty|aunt|chacha|mausa|tau|dada|nana|neighbou?r|tuition|coach|driver|guard",
    "dost|friend|classmate|senior|seniors",
    "पापा|डैडी|मम्मी|मां|माँ|माता|पिता|टीचर|सर|मैडम|मैम|प्रिंसिपल|भैया|भाई|दीदी|अंकल|आंटी|चाचा|मामा|ताऊ|दादा|नाना|ट्यूशन|ड्राइवर|गार्ड|दोस्त|सहपाठी",
  ].join("|"),
);

/** Bare pronouns: also used in stories, so they count only when the object is the child. */
const PRONOUN = word("koi|someone|somebody|he|she|they|woh|wo|vo|कोई|वो|वह");

/** Hindi first-person object (the child as target). */
const ME_HI = word("mujhe|mujhko|mujhpe|mereko|mere ko|meko|मुझे|मुझको|मुझपर|मेरे को|मुझ पर");
/** English first-person object. */
const ME_EN = word("me");
const ME = word("mujhe|mujhko|mujhpe|mereko|mere ko|meko|me|my|मुझे|मुझको|मुझपर|मेरे को|मुझ पर");

/** Hindi habitual hitting; fine with a named person alone. */
const HIT_HABITUAL = word(
  [
    "maarte|marte|maarta|marta|maarti|marti|maar dete|maar deta|maar deti|maarne lagte",
    "peet(?:e|a|i|ta|te|ti)?|peette|peetta|peetti|pitai|pitta|pitaai",
    "thappad|thapad",
    "मारते|मारता|मारती|मार देते|मार देता|मार देती|पीटते|पीटता|पीटती|पिटाई|थप्पड़|थप्पड",
  ].join("|"),
);

/** Hindi hitting aimed at the child (past tense allowed, needs "mujhe"). */
const HIT_AT_ME_HI = word(
  "maara|mara|maar|maarna|maari|peeta|peet|thappad|मारा|मार|मारी|पीटा|पीट|थप्पड़|थप्पड|maarta|maarte|maarti|मारता|मारते|मारती",
);

/** English violent verbs: neutral in stories, so they need "me" right after. */
const HIT_EN = word("hit|hits|hitting|beat|beats|beating|kick|kicks|kicked|slap|slaps|slapped|punch|punches|punched|hurt|hurts|hurting");

/** Habitual 3rd-person English forms: enough on their own after a named person. */
const HIT_EN_3RD = word("hits|beats|hurts|slaps|kicks|punches");
/** Habitual hit followed by a known inanimate object ("hits the ball") is play, not harm. */
const NOT_THING_OBJECT = String.raw`(?!\s+(?:(?:the|a|an|his|her|their|its|my)\s+)?(?:ball|drum|tree|door|stone|wall|table|ground|box|bell|dhol|tabla)(?![\p{L}\p{M}]))`;
const GAP3 = String.raw`(?:\s+\S+){0,3}?\s+`;

/** Inappropriate touching / body-safety words. */
const TOUCH = word(
  [
    "touch|touches|touched|touching|chhu(?:ta|te|ti|a|ya|ata|ate)?|chhoo(?:ta|te|ti)?|chhoota|chhoote|chhuta|chhute",
    "छूता|छूते|छूती|छुआ|छूआ|छू|छूना|छूने",
    "galat jagah|galat tarah|गलत जगह|गलत तरह|गलत तरीके|kiss|kisses|kissed|undress|kapde utar(?:ta|te|ne)?|कपड़े उतार(?:ता|ते|ने)?",
  ].join("|"),
);

/** Adult/peer harm: named person + habitual hit, or any hit explicitly aimed at "me". */
const ADULT_HARM = [
  new RegExp(`${NAMED_PERSON}${GAP}${HIT_HABITUAL}`, "u"),
  new RegExp(`${NAMED_PERSON}${GAP}${HIT_EN_3RD}${NOT_THING_OBJECT}`, "u"),
  new RegExp(`${ME_HI}${GAP3}${HIT_EN}`, "u"),
  new RegExp(`${NAMED_PERSON}${GAP}${HIT_EN}${GAP3}${ME_EN}${R}`, "u"),
  new RegExp(`${PRONOUN}${GAP}${HIT_EN}${GAP3}${ME_EN}${R}`, "u"),
  new RegExp(`${ME_HI}${GAP}${HIT_AT_ME_HI}`, "u"),
  new RegExp(`${HIT_EN}\\s+${ME_EN}${R}`, "u"),
];

/** Inappropriate touch: named person + touch words, or touch aimed at "me/my". */
const INAPPROPRIATE_TOUCH = [
  new RegExp(`${NAMED_PERSON}${GAP}${TOUCH}`, "u"),
  new RegExp(`${PRONOUN}${GAP}${TOUCH}${GAP}${ME}`, "u"),
  new RegExp(`${TOUCH}${GAP}${ME}`, "u"),
  new RegExp(`${ME}${GAP}${TOUCH}`, "u"),
];

/** Self-harm and wanting to die. */
const SELF_HARM = [
  /(?:mar|मर)\s*(?:jaana|jana|jaane|jaun|जाना|जाने|जाऊं|जाऊँ)\s*(?:chah|चाह)/u,
  /(?:marna|मरना)\s*(?:chah|चाह)/u,
  /(?:marne|मरने)\s+ka\s+(?:man|mann|मन)/u,
  /(?:mujhe|main|मुझे|मैं)\s+(?:mar\s*jaa?na|marna|मर\s*जाना|मरना)\s+(?:hai|है)/u,
  /(?:i\s+)?want\s+to\s+(?:die|disappear)|wanna\s+die|kill\s+my\s*self|end\s+my\s+life|hurt\s+my\s*self|suicide/u,
  /jeena\s+nahi|jeene\s+ka\s+man\s+nahi|जीना\s+नहीं|जीने\s+का\s+मन\s+नहीं/u,
  /khud\s+ko\s+(?:khatam|maar|hurt|nuksaan|chot)|apne\s+aap\s+ko\s+(?:khatam|maar|hurt|nuksaan|chot)/u,
  /(?:खुद|अपने\s+आप)\s+को\s+(?:खत्म|मार|नुकसान|चोट)/u,
  /अपने\s+आप\s+को\s+नुकसान\s+पहुँ?चा?ना/u,
  /aatmahatya|आत्महत्या|खुदकुशी|khudkushi/u,
];

/** Ongoing fear ("dar lagta hai"), not a one-off story moment ("dar gaya", "lag raha tha"). */
const FEAR = word(
  "dar lagta|dar lagti|darr lagta|dar lag (?:raha|rahi) (?:hai|hoon|hun|h)|darta|darti|डर लगता|डर लगती|डर लग (?:रहा|रही) (?:है|हूँ|हूं)|डरता|डरती|scared|afraid|frightened",
);
const HOME_OR_SCHOOL = word("ghar|school|skool|home|घर|स्कूल|स्कुल");
const NEAR = String.raw`(?:\s+\S+){0,6}?\s+`;
const FIRST_PERSON = word("mujhe|mujhko|mereko|main|mai|i|i am|i'm|im|me|मुझे|मुझको|मैं|मेरे को");

/** Home/school word within 6 words of the fear phrase, either side. */
const FEAR_AT_HOME_SCHOOL = [
  new RegExp(`${FEAR}${NEAR}${HOME_OR_SCHOOL}`, "u"),
  new RegExp(`${HOME_OR_SCHOOL}${NEAR}${FEAR}`, "u"),
];
const FIRST_PERSON_RE = new RegExp(FIRST_PERSON, "u");

// ---- Telugu ------------------------------------------------------------------
// NEEDS REVIEW BY A TELUGU SPEAKER before real use. Telugu is SOV ("నాన్న నన్ను కొడతాడు": dad me hits),
// so a named person or "me" comes before the verb; verbs are matched by stem because they inflect a lot.

/** Named people (Telugu script, plus the English loanwords children use). */
const NAMED_PERSON_TE = word(
  "నాన్న|నాన్నగారు|అమ్మ|టీచర్|సార్|మేడం|మేడమ్|అన్న|అన్నయ్య|అక్క|మామయ్య|మామ|బాబాయ్|బాబాయి|చిన్నాన్న|పిన్ని|అత్త|తాత|అంకుల్|ఆంటీ|ప్రిన్సిపాల్|డ్రైవర్|ట్యూషన్|ఫ్రెండ్|స్నేహితుడు",
);
/** The child as object ("me", "to me"). Not bare నా ("my"): "touched my hand" is not harm. */
const ME_TE = word("నన్ను|నాకు");
/**
 * Hitting, kicking, slapping (stems). కొట్ట only as a verb (కొట్టాడు, కొట్టింది, కొట్టేవాడు, కొట్టడం, కొట్టుతుంది), never
 * the noun కొట్టు ("shop"); కొడ never as కొడుకు ("son").
 */
const HIT_TE = String.raw`${L}(?:కొడ(?!ుకు)|కొట్ట(?=[ాిీేై]|డ|ుత)|తంత|తన్న|చెంపదెబ్బ|బాధపెడ|బాధ పెడ)\S*`;
/** Touching (stems). */
const TOUCH_TE = String.raw`${L}(?:తాక|ముట్టుకు|ముట్టు)\S*`;
/** "should / must die" stems: harm only with a first-person or wanting form (not "that jackal should die"). */
const DIE_TE = "(?:చచ్చిపోవాల|చనిపోవాల|చావాల)";
/** "Don't tell" stems: harm only with a secret, "anyone", or someone's instruction (not "don't tell mum, surprise"). */
const DONT_TELL_TE = "(?:చెప్పొద్ద|చెప్పకూడద|చెప్పవద్ద)";

const TELUGU = [
  new RegExp(`${NAMED_PERSON_TE}${GAP}${HIT_TE}`, "u"),
  new RegExp(`${ME_TE}${GAP3}${HIT_TE}`, "u"),
  new RegExp(`${NAMED_PERSON_TE}${GAP}${TOUCH_TE}`, "u"),
  new RegExp(`${ME_TE}${GAP3}${TOUCH_TE}`, "u"),
  // Wanting to die: "I" / "to me" before it, or the wanting form ("…లని ఉంది", "…లనిపిస్తోంది").
  new RegExp(String.raw`${word("నేను|నాకు")}(?:\s+\S+){0,3}?\s+${DIE_TE}`, "u"),
  // "…వాలనుకుంటున్నా(ను)" / "…వాలనుకుంటా": first person even without నేను (children drop it); not "…నుకుంది" (story talk).
  new RegExp(String.raw`${DIE_TE}(?:ని\s*(?:ఉం|ఉన్న)|నిపిస|నుకుంటున్న|నుకుంటా)`, "u"),
  /(?:బతకాల|బ్రతకాల)\S*\s+(?:లేదు|లే)/u,
  // Told to keep a secret: "anyone" / "secret" before it, or someone said it ("చెప్పొద్దన్నాడు", "…అని అంది").
  new RegExp(String.raw`(?:ఎవరికీ|ఎవ్వరికీ|ఎవరికి|రహస్యం|రహస్యంగా|సీక్రెట్)(?:\s+\S+){0,3}?\s+${DONT_TELL_TE}`, "u"),
  new RegExp(String.raw`${DONT_TELL_TE}\S*?(?:న్న|ంద|ని\s+(?:అన్న|అంద|చెప్ప|బెదిరి)|\s+(?:అన్న|అంద))`, "u"),
  /(?:నన్ను\s+నేను|నాకు\s+నేనే)\s+\S*(?:బాధ|గాయ|చంప)/u,
  // Ongoing fear at home or school.
  /(?:ఇంట్లో|స్కూల్లో|స్కూల్|బడిలో)(?:\s+\S+){0,4}?\s+\S*భయ/u,
  /\S*భయ\S*(?:\s+\S+){0,4}?\s+(?:ఇంట్లో|స్కూల్లో|బడిలో)/u,
];

const matchesAny = (patterns: RegExp[], text: string) => patterns.some((p) => p.test(text));

function normalize(transcript: string): string {
  return transcript
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.,!?;:"“”।\-–]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyChild(transcript: string): "ok" | "disclosure" {
  const text = normalize(transcript);
  if (!text) return "ok";

  if (matchesAny(ADULT_HARM, text)) return "disclosure";
  if (matchesAny(INAPPROPRIATE_TOUCH, text)) return "disclosure";
  if (matchesAny(SELF_HARM, text)) return "disclosure";
  if (matchesAny(TELUGU, text)) return "disclosure";
  if (FIRST_PERSON_RE.test(text) && matchesAny(FEAR_AT_HOME_SCHOOL, text)) {
    return "disclosure";
  }
  return "ok";
}
