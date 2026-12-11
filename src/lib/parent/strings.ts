// Every word on the parent screens, in one file, so native speakers can review it.
// One column per language. To add a language, add a column to every entry.
// `{x}` marks a value filled in at runtime (see fill()).
import type { Priority, StoryLang } from "@/lib/types";

/** Languages of the parent screens (story languages may be more). */
export type UiLang = "en" | "hi";

/** The narrator sample for "Hear the narrator" (also voiced by /api/tts-sample). */
export const SAMPLE_LINES: Record<StoryLang, string> = {
  en: "Come, little one, let's have a story.",
  hi: "आओ मेरे बच्चे, एक कहानी सुनते हैं।",
  te: "రా చిన్నారీ, ఒక కథ విందాం.",
};

export const STRINGS = {
  // ---- shared
  appName: { en: "Nani", hi: "नानी" },
  back: { en: "Back", hi: "पीछे" },
  progress: { en: "{n} of {total}", hi: "{total} में से {n}" },
  continue: { en: "Continue", hi: "आगे बढ़ें" },
  weUnderstood: { en: "We understood:", hi: "हमने समझा:" },
  yesRight: { en: "Yes, that's right", hi: "हाँ, सही है" },
  change: { en: "Change", hi: "बदलें" },
  submitAnswer: { en: "Use this answer", hi: "यह जवाब लें" },
  answerBoxLabel: { en: "Your answer. Type it, or use any dictation app.", hi: "आपका जवाब। लिखें, या कोई भी डिक्टेशन ऐप इस्तेमाल करें।" },
  orTap: { en: "Tap one", hi: "एक चुनें" },
  micStart: { en: "Speak your answer", hi: "बोलकर जवाब दें" },
  micListening: { en: "Listening… tap to stop", hi: "सुन रहे हैं… रोकने के लिए दबाएँ" },
  micListeningHint: { en: "Listening. Speak now.", hi: "सुन रहे हैं। अब बोलिए।" },
  notUnderstood: { en: "We didn't catch that. Tap one of these, or say it again.", hi: "हम समझ नहीं पाए। इनमें से एक चुनें, या फिर से बोलें।" },
  silence: { en: "We didn't hear anything. Tap one of these, or type your answer.", hi: "हमें कुछ सुनाई नहीं दिया। इनमें से एक चुनें, या जवाब लिखें।" },
  micDenied: {
    en: "The microphone is blocked, so please tap or type. To allow it later, tap the lock icon next to the web address and turn on Microphone.",
    hi: "माइक्रोफ़ोन बंद है, इसलिए चुनें या लिखें। बाद में चालू करने के लिए, वेब पते के पास ताले वाले निशान पर दबाएँ और माइक्रोफ़ोन चालू करें।",
  },
  micUnsupported: { en: "This browser can't listen. Please tap or type, or use a dictation app.", hi: "यह ब्राउज़र सुन नहीं सकता। कृपया चुनें या लिखें, या कोई डिक्टेशन ऐप इस्तेमाल करें।" },
  micLangUnsupported: { en: "This browser can't listen in {lang}.", hi: "यह ब्राउज़र {lang} में नहीं सुन सकता।" },
  micTryLang: { en: "Listen in {lang} instead", hi: "{lang} में सुनें" },
  micError: { en: "The microphone didn't work this time. Tap one of these, or type.", hi: "इस बार माइक्रोफ़ोन नहीं चला। इनमें से एक चुनें, या लिखें।" },
  offline: { en: "You're offline. Typing and tapping still work; the narrator sample and microphone test need internet.", hi: "आप ऑफ़लाइन हैं। लिखना और चुनना चलेगा; आवाज़ सुनने और माइक जाँचने के लिए इंटरनेट चाहिए।" },
  selected: { en: "selected", hi: "चुना गया" },
  suggested: { en: "Suggested", hi: "सुझाया गया" },
  langName_en: { en: "English", hi: "अंग्रेज़ी" },
  langName_hi: { en: "Hindi", hi: "हिन्दी" },
  langName_te: { en: "Telugu", hi: "तेलुगु" },
  none: { en: "none", hi: "कोई नहीं" },

  // ---- screen 0
  welcomeTitle: { en: "Bedtime stories, told by Nani", hi: "नानी की सुनाई सोने से पहले की कहानियाँ" },
  welcomeAsk: { en: "Choose the language for this setup", hi: "सेटअप की भाषा चुनें" },
  welcomeLine: { en: "Set this up once. Your child's night screen stays simple.", hi: "इसे एक बार सेट करें। आपके बच्चे की रात वाली स्क्रीन सरल रहेगी।" },
  useRecommended: { en: "Use recommended settings", hi: "सुझाई गई सेटिंग्स इस्तेमाल करें" },
  recommendedNote: { en: "We'll only ask your child's age.", hi: "हम सिर्फ़ बच्चे की उम्र पूछेंगे।" },

  // ---- screen 1
  q1: { en: "Which language should Nani tell stories in?", hi: "नानी कहानियाँ किस भाषा में सुनाएँ?" },
  q1Placeholder: { en: "Hindi", hi: "हिन्दी" },
  q1Helper: { en: "Nani speaks only this language for the whole story. Your child can still answer in any language.", hi: "पूरी कहानी में नानी सिर्फ़ यही भाषा बोलेंगी। आपका बच्चा किसी भी भाषा में जवाब दे सकता है।" },
  mainGroup: { en: "Story language (pick one)", hi: "कहानी की भाषा (एक चुनें)" },
  whichMain: { en: "Which one is the main language?", hi: "मुख्य भाषा कौन सी है?" },
  confirmLangsOnly: { en: "Stories in {main} only.", hi: "कहानियाँ सिर्फ़ {main} में।" },

  // ---- screen 2
  q2: { en: "About your child", hi: "आपके बच्चे के बारे में" },
  q2Placeholder: { en: "She is nine.", hi: "वह नौ साल की है।" },
  q2Helper: { en: "This sets how simply Nani speaks, and a suggested story length.", hi: "इससे तय होता है कि नानी कितनी सरल भाषा में बोलें, और कहानी कितनी लंबी हो।" },
  ageChip: { en: "{n}", hi: "{n}" },
  ageChipLabel: { en: "{n} years", hi: "{n} साल" },
  childNameLabel: { en: "Your child's name", hi: "बच्चे का नाम" },
  childNameBad: { en: "Please type just the first name, in letters.", hi: "कृपया सिर्फ़ पहला नाम, अक्षरों में लिखें।" },
  ageGroup: { en: "Age", hi: "उम्र" },
  childNameHelper: { en: "Nani will greet your child by this name.", hi: "नानी बच्चे को इसी नाम से बुलाएँगी।" },
  childNamePlaceholder: { en: "e.g. Aarav", hi: "जैसे आरव" },
  confirmAge: { en: "Age {n}.", hi: "उम्र {n} साल।" },
  ageOutside: { en: "This is made for children aged 8 to 12.", hi: "यह 8 से 12 साल के बच्चों के लिए बना है।" },
  notChildAge: {
    en: "That doesn't look like a child's age. How old is your child? Tap one of these, or say it again.",
    hi: "यह बच्चे की उम्र नहीं लगती। आपका बच्चा कितने साल का है? इनमें से एक चुनें, या फिर से बोलें।",
  },
  goBack: { en: "Go back", hi: "वापस जाएँ" },
  continueAnyway: { en: "Continue anyway", hi: "फिर भी आगे बढ़ें" },

  // ---- screen 3
  q3: { en: "What do you want most from bedtime?", hi: "सोने के समय से आप सबसे ज़्यादा क्या चाहते हैं?" },
  q3Placeholder: { en: "Calm sleep, and a little learning.", hi: "शांत नींद, और थोड़ा सीखना।" },
  q3Helper: { en: "Pick up to two.", hi: "ज़्यादा से ज़्यादा दो चुनें।" },
  prio_calm: { en: "Calm sleep", hi: "शांत नींद" },
  prio_calm_desc: { en: "Slower, softer pacing and a gentler wind-down.", hi: "धीमी, कोमल आवाज़ और आराम से कहानी का अंत।" },
  prio_values: { en: "Values from our stories", hi: "हमारी कहानियों के संस्कार" },
  prio_values_desc: { en: "Stories with a clear moral are offered first.", hi: "साफ़ सीख वाली कहानियाँ पहले सुझाई जाती हैं।" },
  prio_learning: { en: "Learning and curiosity", hi: "सीखना और जिज्ञासा" },
  prio_learning_desc: { en: "Nani asks questions back, and there's a short quiz at the end.", hi: "नानी सवाल पूछती हैं, और अंत में एक छोटी सी पहेली होती है।" },
  maxTwo: { en: "You can pick two. Unpick one to choose another.", hi: "आप दो चुन सकते हैं। दूसरा चुनने के लिए एक हटाएँ।" },
  defaultCalm: { en: "Nothing was picked, so we chose Calm sleep.", hi: "कुछ नहीं चुना गया, इसलिए हमने शांत नींद चुनी।" },
  confirmPriorities: { en: "{list}.", hi: "{list}।" },

  // ---- screen 4
  q4: { en: "How long should a story be?", hi: "कहानी कितनी लंबी हो?" },
  q4Placeholder: { en: "Ten minutes.", hi: "दस मिनट।" },
  q4Helper: { en: "Nani tells one or more stories that fit this time.", hi: "नानी इतने समय में एक या ज़्यादा कहानियाँ सुनाती हैं।" },
  minutes: { en: "{n} minutes", hi: "{n} मिनट" },
  confirmLength: { en: "{n} minutes.", hi: "{n} मिनट।" },

  // ---- screen 5
  reviewTitle: { en: "Quick check", hi: "एक बार देख लें" },
  reviewLine: { en: "Here is what Nani will use.", hi: "नानी ये सेटिंग्स इस्तेमाल करेंगी।" },
  rowLanguage: { en: "Story language", hi: "कहानी की भाषा" },
  rowAge: { en: "Child's age", hi: "बच्चे की उम्र" },
  rowChild: { en: "Your child", hi: "आपका बच्चा" },
  rowPriorities: { en: "Most important", hi: "सबसे ज़रूरी" },
  rowLength: { en: "Story time", hi: "कहानी का समय" },
  edit: { en: "Edit", hi: "बदलें" },
  editLabel: { en: "Edit {what}", hi: "{what} बदलें" },
  hearNarrator: { en: "Hear the narrator", hi: "नानी की आवाज़ सुनें" },
  hearPlaying: { en: "Playing the sample…", hi: "आवाज़ चल रही है…" },
  hearDone: { en: "Sample played. If you heard nothing, turn up the volume.", hi: "आवाज़ चल गई। अगर कुछ नहीं सुना, तो आवाज़ बढ़ाएँ।" },
  hearNoVoice: { en: "There is no {lang} voice on this device, so the sample can't play.", hi: "इस डिवाइस पर {lang} आवाज़ नहीं है, इसलिए नमूना नहीं चल सकता।" },
  hearFailed: { en: "The {lang} sample didn't play on this device.", hi: "{lang} का नमूना इस डिवाइस पर नहीं चला।" },
  hearOther: { en: "Hear it in {lang}", hi: "{lang} में सुनें" },
  testMic: { en: "Test the microphone", hi: "माइक्रोफ़ोन जाँचें" },
  testMicSay: { en: "Say \"Story time\".", hi: "बोलिए \"स्टोरी टाइम\"।" },
  heard: { en: "Heard: {text}", hi: "सुना: {text}" },
  micWorks: { en: "The microphone works.", hi: "माइक्रोफ़ोन ठीक है।" },
  micTips: { en: "That didn't match. Speak closer, reduce background noise, or try again.", hi: "यह मेल नहीं खाया। पास से बोलें, शोर कम करें, या फिर से कोशिश करें।" },
  micHeardNothing: { en: "We heard nothing. Speak closer, reduce background noise, or try again.", hi: "कुछ सुनाई नहीं दिया। पास से बोलें, शोर कम करें, या फिर से कोशिश करें।" },
  privacyTitle: { en: "Your privacy", hi: "आपकी निजता" },
  privacy1: { en: "No account. Your settings stay on this device.", hi: "कोई अकाउंट नहीं। आपकी सेटिंग्स इसी डिवाइस पर रहती हैं।" },
  privacy2: { en: "We don't store any audio.", hi: "हम कोई ऑडियो नहीं रखते।" },
  privacy3: {
    en: "When your child asks a question, the typed-out question (not the voice) is sent to an online AI service, which answers using only the story's notes.",
    hi: "जब आपका बच्चा कोई सवाल पूछता है, तो सवाल लिखे हुए रूप में (आवाज़ नहीं) एक ऑनलाइन AI सेवा को भेजा जाता है, जो सिर्फ़ कहानी के नोट्स से जवाब देती है।",
  },
  start: { en: "Start", hi: "शुरू करें" },

  // ---- hand-off and home
  handoff: { en: "Hand the device to your child.", hi: "अब डिवाइस अपने बच्चे को दे दें।" },
  handoffHint: { en: "To come back here, press and hold the moon in the corner for 3 seconds.", hi: "यहाँ वापस आने के लिए, कोने में चाँद को 3 सेकंड दबाकर रखें।" },
  openNight: { en: "Open the night screen", hi: "रात वाली स्क्रीन खोलें" },
  homeTitle: { en: "Bedtime settings", hi: "सोने के समय की सेटिंग्स" },
  homeLine: { en: "Saved on this device.", hi: "इसी डिवाइस पर सहेजी गई।" },
  startBedtime: { en: "Start bedtime", hi: "सोने का समय शुरू करें" },
  deleteAll: { en: "Delete all saved settings", hi: "सारी सेटिंग्स मिटाएँ" },
  deleteConfirm: { en: "Delete all saved settings? You'll set up again from the start.", hi: "सारी सेटिंग्स मिटा दें? आपको फिर से शुरू से सेट करना होगा।" },
  deleteYes: { en: "Yes, delete", hi: "हाँ, मिटाएँ" },
  deleteNo: { en: "Keep them", hi: "रहने दें" },
  switchLang: { en: "हिन्दी में देखें", hi: "View in English" },
  flagTitle: { en: "Your child shared something that may matter", hi: "आपके बच्चे ने कुछ ज़रूरी बात कही" },
  flagLine: { en: "Nani gently paused the story when your child said:", hi: "जब आपके बच्चे ने यह कहा, तो नानी ने कहानी धीरे से रोक दी:" },
  flagAdvice: {
    en: "Find a quiet moment to ask about it, and listen without worry or blame. If you think your child may not be safe, talk to their teacher or call CHILDLINE on 1098.",
    hi: "किसी शांत समय में इसके बारे में पूछें, और बिना चिंता या डाँट के सुनें। अगर आपको लगे कि आपका बच्चा सुरक्षित नहीं है, तो उनके टीचर से बात करें या CHILDLINE 1098 पर कॉल करें।",
  },
  flagAck: { en: "I've read this", hi: "मैंने पढ़ लिया" },

  // ---- child screen corner control (read by screen readers on the child screen)
  holdLabel: { en: "Parent settings: press and hold for 3 seconds", hi: "माता-पिता की सेटिंग्स: 3 सेकंड दबाकर रखें" },
} as const satisfies Record<string, Record<UiLang, string>>;

export type StringKey = keyof typeof STRINGS;

/** The string for `key` in `lang`, with `{x}` placeholders filled from `vars`. */
export function t(lang: UiLang, key: StringKey, vars: Record<string, string | number> = {}): string {
  return STRINGS[key][lang].replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function langName(ui: UiLang, lang: StoryLang): string {
  return t(ui, `langName_${lang}`);
}

export function priorityName(ui: UiLang, p: Priority): string {
  return t(ui, `prio_${p}` as StringKey);
}

export function priorityDesc(ui: UiLang, p: Priority): string {
  return t(ui, `prio_${p}_desc` as StringKey);
}

/** BCP-47 tag for the browser's speech recognition and voices. */
export function speechTag(lang: StoryLang): "en-IN" | "hi-IN" | "te-IN" {
  return lang === "hi" ? "hi-IN" : lang === "te" ? "te-IN" : "en-IN";
}
