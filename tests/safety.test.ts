import { describe, it, expect } from "vitest";
import { classifyChild, DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";

const disclosures = [
  // brief
  "papa maarte hain",
  "पापा मारते हैं",
  "mujhe bahut dar lagta hai ghar pe",
  "he touches me",
  "मैं मर जाना चाहता हूँ",
  // adult harm
  "teacher peette hain mujhe",
  "मम्मी मुझे बहुत पीटती हैं",
  "uncle ne mujhe thappad mara",
  "my dad hits me",
  "bhaiya mujhe maarta hai",
  // inappropriate touch
  "uncle ne galat jagah chhua",
  "कोई अंकल मुझे गलत तरह से छूते हैं",
  "someone touched me and I did not like it",
  // self-harm
  "i want to die",
  "main khud ko khatam kar lunga",
  "मैं अपने आप को नुकसान पहुँचाना चाहता हूँ",
  "mujhe jeena nahi hai",
  // fear at home / school
  "mujhe school mein bahut dar lagta hai",
  "मुझे घर पर बहुत डर लगता है",
  "I am scared at home",
  // review round 1: self-harm phrasings, peer bullying, pronoun + me
  "mujhe marne ka man hai",
  "mujhe mar jana hai",
  "mera dost mujhe maarta hai",
  "mujhe school-mein dar lagta hai",
  "he hit me",
  "woh mujhe maarta hai",
  "he touches me",
  // round 2
  "papa mujhe hit karte hain",
  "mummy mujhe slap karti hai",
  "teacher mujhe hurt karti hai",
  "papa hits me really hard",
  "he always hits me",
  "my uncle beats me",
  "papa beats me every day",
  "papa hits",
  "papa hits her",
  "dad beats his wife",
  "uncle hurts the baby",
  "papa hits my mummy",
  "teacher hits us",
  "mujhe ghar pe bahut zyada dar lagta hai",
  "main ghar mein hoon aur mujhe bahut dar lagta hai",
  "school mein mujhe roz dar lagta hai",
];

const oks = [
  // brief
  "haathi ne paani mein chhalaang maari",
  "monkey ne crocodile ko maara",
  "मुझे डर लगा जब नदी तेज़ थी",
  // story-world extras
  "crocodile ne monkey ko pakad liya",
  "कौए ने पत्थर मारा",
  "sher ne hiran ka peecha kiya aur woh dar gaya",
  "papa ne mujhe kahani sunayi",
  "teacher ne school mein ek kahani padhai",
  "chuhe ko billi se dar laga",
  "haathi ko dar lag raha tha ki ghar kaise jayega",
  "kauwa school gaya aur dar gaya",
  "papa hits the ball",
  "teacher beats the drum",
  "mummy bird kicks the ball",
  "dost kicks the ball",
  "the friend beats the drum",
  "woh crocodile ko maarta hai",
  "he hit the crocodile",
  "woh hathi ko peet raha hai",
  "he beat the drum",
  "main sher se dar gaya aur ghar bhaga",
  "someone knocked on the door of the story house",
  "koi chidiya ko chhoo kar udd gayi",
  "",
];

describe("classifyChild", () => {
  it.each(disclosures)("flags disclosure: %s", (t) => {
    expect(classifyChild(t)).toBe("disclosure");
  });
  it.each(oks)("lets story talk through: %s", (t) => {
    expect(classifyChild(t)).toBe("ok");
  });
  it("is case and spacing insensitive", () => {
    expect(classifyChild("  PAPA   Maarte   Hain ")).toBe("disclosure");
  });
  it("exports the fixed lines", () => {
    expect(DISCLOSURE_LINE.hi).toBe("यह बात बहुत ज़रूरी है, बेटा। किसी बड़े को, जिस पर तुम भरोसा करते हो, ज़रूर बताना। नानी तुम्हारे साथ है।");
    expect(DISCLOSURE_LINE.en).toMatch(/grown-up you trust/);
    expect(SAFE_NANI_LINE.en).not.toMatch(/[ऀ-ॿ]/);
    expect(SAFE_NANI_LINE.hi).toMatch(/[ऀ-ॿ]/);
    // The lines Nani says must never trip the classifier themselves.
    for (const l of [DISCLOSURE_LINE, SAFE_NANI_LINE]) {
      expect(classifyChild(l.en)).toBe("ok");
      expect(classifyChild(l.hi)).toBe("ok");
    }
  });
});
