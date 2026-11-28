"use client";

import { useId } from "react";
import "./NaniAvatar.css";

export type NaniMood = "idle" | "speaking" | "listening" | "thinking" | "happy";

type Props = {
  size: number;
  mood: NaniMood;
  className?: string;
};

/**
 * Nani, drawn as inline SVG and split into animatable groups.
 *
 * Every idle loop (blink, breath, sway, glance) always runs; a mood only
 * moves "pose" groups (which transition) and crossfades feature variants,
 * so switching moods never snaps. All motion lives in NaniAvatar.css.
 */
export function NaniAvatar({ size, mood, className }: Props) {
  const clipId = `nani-frame-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const small = size < 120;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label="Nani"
      data-mood={mood}
      data-small={small ? "" : undefined}
      className={["nani-avatar", className].filter(Boolean).join(" ")}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="100" cy="100" r="96" />
        </clipPath>
      </defs>

      <circle cx="100" cy="100" r="96" fill="#FDEE8C" />

      {/* listening: soft rings breathing outward from behind her */}
      <g className="nani-rings">
        <circle className="nani-ring-a" cx="100" cy="100" r="88" />
        <circle className="nani-ring-b" cx="100" cy="100" r="88" />
      </g>

      <g clipPath={`url(#${clipId})`}>
        {/* lamp glow behind her */}
        <circle cx="100" cy="92" r="70" fill="#FFF7C9" />
        <g className="nani-breathe">
          <g className="nani-body">
            <path d="M22 210 C26 160 62 140 100 140 C138 140 174 160 178 210 Z" fill="#2F7A68" />
            <path d="M58 150 C86 168 118 186 150 214 L176 214 C150 180 116 158 82 142 Z" fill="#F2C14E" />
            <path
              d="M64 147 C90 164 120 182 148 208"
              fill="none"
              stroke="#C9972A"
              strokeWidth="2"
              strokeDasharray="1 5"
              strokeLinecap="round"
            />
            <path d="M84 140 Q100 154 116 140 Z" fill="#B97A50" />
          </g>
        </g>
      </g>

      <g className="nani-breathe">
        {/* neck stays put; the head pivots on top of it */}
        <rect x="89" y="118" width="22" height="24" rx="8" fill="#B97A50" />

        <g className="nani-head-pose">
          <g className="nani-nod">
            <g className="nani-sway">
              {/* hair back and bun */}
              <ellipse cx="100" cy="88" rx="45" ry="47" fill="#E4DED2" />
              <circle cx="100" cy="41" r="16" fill="#E4DED2" />
              <path d="M88 38 Q100 30 112 38" fill="none" stroke="#CFC7B7" strokeWidth="2" strokeLinecap="round" />

              {/* ears and swinging earrings */}
              <circle cx="64" cy="97" r="6" fill="#BE8156" />
              <circle cx="136" cy="97" r="6" fill="#BE8156" />
              <g className="nani-earring-l">
                <circle cx="64" cy="107" r="3.5" fill="#E6B23C" />
                <circle cx="64" cy="112" r="1.6" fill="#C9972A" />
              </g>
              <g className="nani-earring-r">
                <circle cx="136" cy="107" r="3.5" fill="#E6B23C" />
                <circle cx="136" cy="112" r="1.6" fill="#C9972A" />
              </g>

              {/* face */}
              <ellipse cx="100" cy="94" rx="35" ry="38" fill="#C98B5E" />

              {/* features drift a little more than the head: reads as a gentle turn */}
              <g className="nani-turn">
                {/* cheeks */}
                <g className="nani-cheeks">
                  <ellipse cx="78" cy="110" rx="6.5" ry="4" fill="#E58B72" />
                  <ellipse cx="122" cy="110" rx="6.5" ry="4" fill="#E58B72" />
                </g>

                {/* smile creases at the eye corners (happy) */}
                <g className="nani-creases" fill="none" stroke="#A86E46" strokeWidth="1.4" strokeLinecap="round">
                  <path d="M70.5 97 L67.5 95.5 M71 100 L68 100.5" />
                  <path d="M129.5 97 L132.5 95.5 M129 100 L132 100.5" />
                </g>

                {/* open eyes: pose -> glance -> two blink loops -> per-eye pop */}
                <g className="nani-eyes-open">
                  <g className="nani-eye-pose">
                    <g className="nani-glance">
                      <g className="nani-blink-a">
                        <g className="nani-blink-b">
                          <g className="nani-pop-l">
                            <ellipse cx="86" cy="97" rx="3.5" ry="4.2" fill="#3A2A1E" />
                            <circle cx="87.4" cy="95.3" r="1.25" fill="#FFF8EC" />
                          </g>
                          <g className="nani-pop-r">
                            <ellipse cx="114" cy="97" rx="3.5" ry="4.2" fill="#3A2A1E" />
                            <circle cx="115.4" cy="95.3" r="1.25" fill="#FFF8EC" />
                          </g>
                        </g>
                      </g>
                    </g>
                  </g>
                  {/* soft upper lids */}
                  <g fill="none" stroke="#3A2A1E" strokeWidth="1.6" strokeLinecap="round" opacity="0.5">
                    <path d="M80.5 92 Q86 88.4 91.5 92" />
                    <path d="M108.5 92 Q114 88.4 119.5 92" />
                  </g>
                </g>

                {/* crinkled smiling eyes (happy) */}
                <g
                  className="nani-eyes-smile"
                  fill="none"
                  stroke="#3A2A1E"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                >
                  <path d="M80 97.5 Q86 91.5 92 97.5" />
                  <path d="M108 97.5 Q114 91.5 120 97.5" />
                </g>

                {/* eyebrows */}
                <g className="nani-brows" fill="none" stroke="#8C7866" strokeWidth="2.4" strokeLinecap="round">
                  <g className="nani-brow-pop">
                    <path className="nani-brow-l" d="M79 81.5 Q85.5 77.8 92.5 80.5" />
                    <path className="nani-brow-r" d="M107.5 80.5 Q114.5 77.8 121 81.5" />
                  </g>
                </g>

                {/* bindi */}
                <circle cx="100" cy="74" r="3.2" fill="#C2362B" />

                {/* round glasses */}
                <g className="nani-glasses" stroke="#5A4632" strokeWidth="2.6">
                  <circle cx="86" cy="96" r="11.5" fill="#FFFFFF" fillOpacity="0.18" />
                  <circle cx="114" cy="96" r="11.5" fill="#FFFFFF" fillOpacity="0.18" />
                  <path d="M97.5 95 Q100 93 102.5 95" fill="none" strokeLinecap="round" />
                </g>

                {/* nose */}
                <path
                  d="M100 101 Q97 107 100.5 109"
                  fill="none"
                  stroke="#A86E46"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* mouth variants, crossfaded by mood */}
                <path
                  className="nani-mouth nani-mouth-smile"
                  d="M89 115 Q100 124 111 115"
                  fill="none"
                  stroke="#6B3B2A"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  className="nani-mouth nani-mouth-hmm"
                  d="M94 118 Q99 119.5 106 116.5"
                  fill="none"
                  stroke="#6B3B2A"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <g className="nani-mouth nani-mouth-talk">
                  <g className="nani-talk-a">
                    <g className="nani-talk-b">
                      <path
                        d="M90.5 114.5 Q100 112.5 109.5 114.5 Q108 125 100 125 Q92 125 90.5 114.5 Z"
                        fill="#6B3B2A"
                      />
                      <path d="M94.5 121.5 Q100 118.5 105.5 121.5 Q103 124.4 100 124.4 Q97 124.4 94.5 121.5 Z" fill="#D9776A" />
                    </g>
                  </g>
                </g>
                <g className="nani-mouth nani-mouth-grin">
                  <path d="M87.5 113.5 Q100 116.5 112.5 113.5 Q110.5 127.5 100 127.5 Q89.5 127.5 87.5 113.5 Z" fill="#6B3B2A" />
                  <path d="M93 123 Q100 119.5 107 123 Q104 126.8 100 126.8 Q96 126.8 93 123 Z" fill="#D9776A" />
                </g>
              </g>

              {/* hair front with centre parting */}
              <path
                d="M65 88 C66 62 86 52 100 56 C114 52 134 62 135 88 C128 72 114 66 100 68 C86 66 72 72 65 88 Z"
                fill="#F1EDE4"
              />
              <path d="M100 56 L100 67" stroke="#D8D1C2" strokeWidth="1.5" strokeLinecap="round" />
            </g>
          </g>
        </g>
      </g>

      {/* thinking: three little dots float above, to her side */}
      <g className="nani-dots" fill="#5A4632">
        <circle className="nani-dot-1" cx="140" cy="36" r="4" />
        <circle className="nani-dot-2" cx="152" cy="36" r="4" />
        <circle className="nani-dot-3" cx="164" cy="36" r="4" />
      </g>
    </svg>
  );
}
