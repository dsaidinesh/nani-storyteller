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
    expect(DISCLOSURE_LINE).toBe("यह बात बहुत ज़रूरी है, बेटा। किसी बड़े को, जिस पर तुम भरोसा करते हो, ज़रूर बताना। नानी तुम्हारे साथ है।");
    expect(SAFE_NANI_LINE).toBe("चलो, कहानी में आगे देखते हैं क्या हुआ?");
  });
});
