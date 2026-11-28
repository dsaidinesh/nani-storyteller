import { notFound } from "next/navigation";
import { NaniAvatar, type NaniMood } from "@/components/NaniAvatar";

const moods: NaniMood[] = ["idle", "speaking", "listening", "thinking", "happy"];

// Dev-only preview of every NaniAvatar mood at the large and small sizes.
export default function AvatarPreview() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto max-w-5xl p-6">
      <h1 className="mb-6 text-xl font-semibold">NaniAvatar moods</h1>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6">
        {moods.map((mood) => (
          <figure key={mood} className="flex flex-col items-center gap-3">
            <NaniAvatar size={208} mood={mood} />
            <div className="flex items-end gap-3">
              <NaniAvatar size={96} mood={mood} />
              <NaniAvatar size={72} mood={mood} />
            </div>
            <figcaption className="text-sm">{mood}</figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}
