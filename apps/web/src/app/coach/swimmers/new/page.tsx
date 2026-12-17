import type { Metadata } from "next";

import AddCoachSwimmerContent from "@/content/AddCoachSwimmerContent";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Add swimmer · Axiom Aquatics",
};

export default async function AddCoachSwimmerPage() {
  const auth = await requireAuth();
  if (!auth) return null;

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-16">
        <div className="mx-auto max-w-content">
          <h1 className="text-heading mb-6">Add swimmer</h1>
          <p className="text-text-secondary text-sm mb-6">
            Create a swimmer before the family signs up. You can link them to a
            family later.
          </p>
          <AddCoachSwimmerContent />
        </div>
      </main>
    </div>
  );
}
