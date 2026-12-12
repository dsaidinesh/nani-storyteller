/**
 * Local smoke test for the GPT-Live agent, with no browser: joins a room as a pretend child, dispatches the agent
 * (NANI_AGENT_NAME, e.g. nani-live), plays recorded child lines at set times, prints what Nani says (her live
 * captions) and what she shows on screen, and saves her audio to a WAV file.
 *
 *   npm run live:smoke -- <out.wav> <seconds> <at_s>:<child.wav> [<at_s>:<child.wav> ...] [<at_s>:tap:stop]
 *
 * Taps at a time: "<at_s>:tap:stop" presses the Stop button, "<at_s>:tap:pick" taps the first story card shown,
 * "<at_s>:tap:choice" taps the first answer chip shown.
 *
 * Child WAVs: 16-bit PCM mono. Costs a little real model time (about a minute of GPT-Live per run).
 */
import { writeFileSync, readFileSync } from "node:fs";
import { AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, RoomEvent, TrackKind, TrackPublishOptions, TrackSource } from "@livekit/rtc-node";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";

const [out, secondsArg, ...cues] = process.argv.slice(2);
const seconds = Number(secondsArg) || 60;
const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
const agent = process.env.NANI_AGENT_NAME || "nani-live";
if (!url || !key || !secret || !out) throw new Error("usage: live-smoke.mts <out.wav> <seconds> <at>:<file.wav> ...; needs LIVEKIT_* env");

/** A WAV file's 16-bit mono samples and rate. */
function readWav(file: string): { rate: number; pcm: Int16Array } {
  const b = readFileSync(file);
  let o = 12;
  let rate = 16000;
  while (o < b.length - 8) {
    const id = b.toString("ascii", o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === "fmt ") rate = b.readUInt32LE(o + 12);
    if (id === "data") return { rate, pcm: new Int16Array(b.buffer.slice(b.byteOffset + o + 8, b.byteOffset + o + 8 + size)) };
    o += 8 + size + (size % 2);
  }
  throw new Error(`no data chunk in ${file}`);
}
function resample(pcm: Int16Array, from: number, to: number): Int16Array {
  if (from === to) return pcm;
  const n = Math.floor((pcm.length * to) / from);
  const outPcm = new Int16Array(n);
  for (let i = 0; i < n; i++) outPcm[i] = pcm[Math.min(pcm.length - 1, Math.floor((i * from) / to))];
  return outPcm;
}

const RATE = 48000;
const FRAME = RATE / 100; // 10 ms
const timeline = new Int16Array(RATE * seconds);
const taps: { at: number; type: string }[] = [];
/** The first story card and answer chip on screen, for "tap:pick" and "tap:choice". */
let firstCard: string | undefined;
let firstChoice: string | undefined;
for (const cue of cues) {
  const cut = cue.indexOf(":");
  const at = Number(cue.slice(0, cut));
  if (cue.slice(cut + 1).startsWith("tap:")) {
    taps.push({ at, type: cue.slice(cut + 5) });
    continue;
  }
  const { rate, pcm } = readWav(cue.slice(cut + 1));
  timeline.set(resample(pcm, rate, RATE).subarray(0, timeline.length - at * RATE), Math.floor(at * RATE));
}

const settings = { mainLang: "en", alsoFine: [], age: 9, ageBand: "8-9", priorities: (process.env.PRIO ?? "calm").split(","), lengthMin: 5, childName: process.env.CHILD ?? "Aarav" };
const roomName = `nani-smoke-${Date.now()}`;
const token = new AccessToken(key, secret, { identity: "child-smoke" });
token.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true });
token.roomConfig = new RoomConfiguration({ agents: [new RoomAgentDispatch({ agentName: agent, metadata: JSON.stringify(settings) })] });

const room = new Room();
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s`;
const heard: Int16Array[] = [];
let heardRate = 48000;

room.on(RoomEvent.TrackSubscribed, (track) => {
  if (track.kind !== TrackKind.KIND_AUDIO) return;
  void (async () => {
    for await (const f of new AudioStream(track, 48000) as unknown as AsyncIterable<AudioFrame>) {
      heardRate = f.sampleRate;
      heard.push(new Int16Array(f.data));
    }
  })();
});
// Captions arrive as growing interim texts per segment: print each segment once, when it is final.
room.registerTextStreamHandler("lk.transcription", (reader, info) => {
  void reader
    .readAll()
    .then((text) => {
      const final = reader.info.attributes?.["lk.transcription_final"] === "true";
      if (final && text.trim()) console.log(`${stamp()} [${info.identity === "child-smoke" ? "child" : "NANI "}] ${text.trim()}`);
    })
    .catch(() => undefined);
});
process.on("uncaughtException", (e) => {
  if (!String(e).includes("Disconnected")) throw e;
});
room.registerTextStreamHandler("nani.ui", (reader) => {
  void reader.readAll().then((text) => {
    console.log(`${stamp()} [screen] ${text.slice(0, 300)}`);
    const m = JSON.parse(text) as { type: string; cards?: { id: string }[]; options?: { label: string }[] };
    if (m.type === "stories" && m.cards?.length) firstCard = m.cards[0]!.id;
    if (m.type === "choices" && m.options?.length) firstChoice = m.options[0]!.label;
  });
});

await room.connect(url, await token.toJwt(), { autoSubscribe: true, dynacast: false });
const source = new AudioSource(RATE, 1);
const track = LocalAudioTrack.createAudioTrack("mic", source);
const opts = new TrackPublishOptions();
opts.source = TrackSource.SOURCE_MICROPHONE;
await room.localParticipant!.publishTrack(track, opts);
console.log(`${stamp()} joined ${roomName}, agent ${agent}`);
for (const t of taps)
  setTimeout(() => {
    const msg =
      t.type === "pick" ? { type: "pick", storyId: firstCard } : t.type === "choice" ? { type: "choice", label: firstChoice ?? "Yes" } : { type: t.type };
    console.log(`${stamp()} [tap] ${JSON.stringify(msg)}`);
    void room.localParticipant!.sendText(JSON.stringify(msg), { topic: "nani.tap" });
  }, t.at * 1000);

for (let i = 0; i + FRAME <= timeline.length; i += FRAME) {
  await source.captureFrame(new AudioFrame(timeline.slice(i, i + FRAME), RATE, 1, FRAME));
}
const total = heard.reduce((n, a) => n + a.length, 0);
const pcm = new Int16Array(total);
let o = 0;
for (const a of heard) {
  pcm.set(a, o);
  o += a.length;
}
const hdr = Buffer.alloc(44);
hdr.write("RIFF", 0);
hdr.writeUInt32LE(36 + pcm.byteLength, 4);
hdr.write("WAVEfmt ", 8);
hdr.writeUInt32LE(16, 16);
hdr.writeUInt16LE(1, 20);
hdr.writeUInt16LE(1, 22);
hdr.writeUInt32LE(heardRate, 24);
hdr.writeUInt32LE(heardRate * 2, 28);
hdr.writeUInt16LE(2, 32);
hdr.writeUInt16LE(16, 34);
hdr.write("data", 36);
hdr.writeUInt32LE(pcm.byteLength, 40);
writeFileSync(out, Buffer.concat([hdr, Buffer.from(pcm.buffer)]));
console.log(`${stamp()} saved ${(total / heardRate).toFixed(1)} s of Nani's audio to ${out}`);
await room.disconnect().catch(() => undefined);
process.exit(0);
