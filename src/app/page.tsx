import { Button } from "@astryxdesign/core/Button";

// Placeholder until Task 8 builds the Nani screen.
export default function Page() {
  return (
    <main className="min-h-screen grid place-items-center bg-body text-primary p-8">
      <div className="flex flex-col items-center gap-4">
        <h1 className="text-3xl">नानी की कहानी</h1>
        <Button label="Kahani shuru karein" variant="primary" />
      </div>
    </main>
  );
}
