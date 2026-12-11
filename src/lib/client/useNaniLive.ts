"use client";

/**
 * The child's live session with Nani over LiveKit: one room per session, the mic always open (the child can
 * talk over Nani any time), Nani's voice played from her audio track, her words as captions, and her story
 * cards / answer chips / progress coming in on the nani.ui text stream.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack } from "livekit-client";
import { applyUiMsg, beginLiveRecap, loadLiveRecap, saveLiveRecap, worthShowing } from "@/lib/client/liveRecap";
import { parseMsg, TAP_TOPIC, UI_TOPIC, type Choice, type StoryCard, type TapMsg } from "@/lib/live/protocol";
import type { ParentSettings, Recap } from "@/lib/types";

export type LiveScreen = "welcome" | "talk" | "recap" | "resting";
/** What Nani is doing, for her face and the hint line. */
export type Voice = "idle" | "listening" | "thinking" | "speaking";

/** LiveKit's own topic and attribute names for agent transcriptions and state. */
const TRANSCRIPTION_TOPIC = "lk.transcription";
const AGENT_STATE_ATTR = "lk.agent.state";
/** After the Stop button: the longest to wait for Nani's good night before the page ends the session itself. */
const STOP_MAX_MS = 8_000;
/** After "ended": how often to check that Nani has stopped speaking, and the longest to wait for it. */
const LEAVE_CHECK_MS = 1_500;
const LEAVE_MAX_MS = 20_000;
/**
 * How long to wait for Nani to join the room. A deployed agent on LiveKit Cloud's free plan sleeps when idle
 * and takes 10-20 s to wake; past this, the child sees "Nani is resting, try again" instead of waiting forever.
 */
const JOIN_MAX_MS = 45_000;

const voiceOf = (agentState: string | undefined): Voice =>
  agentState === "listening" || agentState === "thinking" || agentState === "speaking" ? agentState : "idle";

export type NaniLive = {
  screen: LiveScreen;
  voice: Voice;
  /** Nani's line so far (grows while she speaks). */
  caption: string;
  cards: StoryCard[];
  choices: Choice[];
  recap: Recap | null;
  /** The browser blocked audio until another tap (iOS / autoplay rules). */
  needsTap: boolean;
  start: () => Promise<void>;
  tap: (m: TapMsg) => void;
  unlockAudio: () => void;
  stop: () => void;
  /** The Stop button (confirmed): good night, then the session ends. */
  endStory: () => void;
};

export function useNaniLive(settings: ParentSettings | null): NaniLive {
  const [screen, setScreen] = useState<LiveScreen>("welcome");
  const [voice, setVoice] = useState<Voice>("idle");
  const [caption, setCaption] = useState("");
  const [cards, setCards] = useState<StoryCard[]>([]);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [recap, setRecap] = useState<Recap | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const recapRef = useRef<Recap | null>(null);
  const endedRef = useRef(false);
  const audioEls = useRef<HTMLMediaElement[]>([]);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A reload after a session shows its recap (and any flag) again.
  useEffect(() => {
    const last = loadLiveRecap();
    if (worthShowing(last)) {
      recapRef.current = last;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- device storage is only readable after mount
      setRecap(last);
      setScreen("recap");
    }
  }, []);

  const teardown = useCallback(() => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
    if (joinTimer.current) clearTimeout(joinTimer.current);
    joinTimer.current = null;
    const room = roomRef.current;
    roomRef.current = null;
    for (const el of audioEls.current) el.remove();
    audioEls.current = [];
    if (room) void room.disconnect();
  }, []);

  useEffect(() => teardown, [teardown]);

  const start = useCallback(async () => {
    if (!settings) return;
    teardown();
    endedRef.current = false;
    // Last session's recap goes, but a disclosure flag no parent has read yet stays (and shows in this recap).
    const seeded = beginLiveRecap();
    recapRef.current = seeded;
    setRecap(seeded);
    setCaption("");
    setCards([]);
    setChoices([]);
    setVoice("thinking");
    setScreen("talk");

    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    const isCurrent = () => roomRef.current === room;
    let agentVoice: Voice = "idle";
    const setAgentVoice = (v: Voice) => {
      agentVoice = v;
      setVoice(v);
    };
    /** After "ended": leave once Nani's good night has finished playing (mic off, room closed). */
    const leaveWhenQuiet = (since: number) => {
      leaveTimer.current = setTimeout(() => {
        leaveTimer.current = null;
        if (!isCurrent()) return;
        if (agentVoice === "speaking" && Date.now() - since < LEAVE_MAX_MS) return leaveWhenQuiet(since);
        teardown();
        setVoice("idle");
      }, LEAVE_CHECK_MS);
    };

    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind !== Track.Kind.Audio || !isCurrent()) return;
      const el = track.attach();
      el.style.display = "none";
      document.body.appendChild(el);
      audioEls.current.push(el);
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsTap(!room.canPlaybackAudio));
    room.on(RoomEvent.ParticipantAttributesChanged, (_changed: Record<string, string>, p) => {
      if (p.identity !== room.localParticipant.identity) setAgentVoice(voiceOf(p.attributes[AGENT_STATE_ATTR]));
    });
    room.on(RoomEvent.ParticipantConnected, (p: RemoteParticipant) => {
      if (joinTimer.current) clearTimeout(joinTimer.current);
      joinTimer.current = null;
      setAgentVoice(voiceOf(p.attributes[AGENT_STATE_ATTR]));
    });
    room.on(RoomEvent.Disconnected, () => {
      if (!isCurrent()) return;
      teardown();
      // Ended by Nani: the recap is already showing. Otherwise the line dropped: show any flag or progress.
      if (!endedRef.current) setScreen(worthShowing(recapRef.current) ? "recap" : "resting");
      setVoice("idle");
    });

    // Nani's words, streamed as she says them. The child's own transcript is not shown.
    room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, async (reader, from) => {
      if (from.identity === room.localParticipant.identity) return;
      let text = "";
      for await (const chunk of reader) {
        if (!isCurrent()) return;
        text += chunk;
        setCaption(text);
      }
    });

    room.registerTextStreamHandler(UI_TOPIC, async (reader) => {
      const m = parseMsg(await reader.readAll(), "ui");
      if (!m || !isCurrent()) return;
      if (m.type === "stories") setCards(m.cards);
      else if (m.type === "choices") setChoices(m.options);
      const next = applyUiMsg(recapRef.current, m);
      if (next !== recapRef.current) {
        recapRef.current = next;
        setRecap(next);
        if (next) saveLiveRecap(next);
      }
      if (m.type === "ended" && !endedRef.current) {
        endedRef.current = true;
        setCards([]);
        setChoices([]);
        setScreen(worthShowing(recapRef.current) ? "recap" : m.reason === "error" ? "resting" : "welcome");
        leaveWhenQuiet(Date.now());
      }
    });

    try {
      const res = await fetch("/api/livekit-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      if (!res.ok) throw new Error(`token ${res.status}`);
      const { serverUrl, token } = (await res.json()) as { serverUrl: string; token: string };
      if (!isCurrent()) return;
      await room.connect(serverUrl, token);
      // Nani joins on her own once the room exists; if she never does, don't leave the child waiting.
      if (room.remoteParticipants.size === 0)
        joinTimer.current = setTimeout(() => {
          joinTimer.current = null;
          if (!isCurrent() || room.remoteParticipants.size > 0) return;
          console.warn("[nani] Nani did not join in time");
          teardown();
          setVoice("idle");
          setScreen(worthShowing(recapRef.current) ? "recap" : "resting");
        }, JOIN_MAX_MS);
      await room.localParticipant.setMicrophoneEnabled(true, { echoCancellation: true, noiseSuppression: true });
      // start() runs from the Start tap, so audio may play now.
      await room.startAudio().catch(() => undefined);
      setNeedsTap(!room.canPlaybackAudio);
    } catch (e) {
      console.warn("[nani] could not start", e instanceof Error ? e.message : e);
      if (!isCurrent()) return;
      teardown();
      setVoice("idle");
      setScreen("resting");
    }
  }, [settings, teardown]);

  const tap = useCallback((m: TapMsg) => {
    const room = roomRef.current;
    if (!room) return;
    if (m.type === "pick") setCards([]);
    else setChoices([]);
    void room.localParticipant.sendText(JSON.stringify(m), { topic: TAP_TOPIC }).catch(() => undefined);
  }, []);

  const unlockAudio = useCallback(() => {
    const room = roomRef.current;
    if (room) void room.startAudio().then(() => setNeedsTap(!room.canPlaybackAudio));
  }, []);

  const stop = useCallback(() => {
    endedRef.current = true;
    teardown();
    setVoice("idle");
    setScreen("welcome");
  }, [teardown]);

  /**
   * The child's Stop button (already confirmed): Nani says a short good night and the session ends as usual
   * (recap). If she hasn't ended it in time (e.g. she's gone), the page ends it itself.
   */
  const endStory = useCallback(() => {
    const room = roomRef.current;
    if (!room || endedRef.current) return;
    setCards([]);
    setChoices([]);
    void room.localParticipant.sendText(JSON.stringify({ type: "stop" } satisfies TapMsg), { topic: TAP_TOPIC }).catch(() => undefined);
    setTimeout(() => {
      if (endedRef.current || roomRef.current !== room) return;
      endedRef.current = true;
      teardown();
      setVoice("idle");
      setScreen(worthShowing(recapRef.current) ? "recap" : "welcome");
    }, STOP_MAX_MS);
  }, [teardown]);

  return { screen, voice, caption, cards, choices, recap, needsTap, start, tap, unlockAudio, stop, endStory };
}
