import { useOptimistic, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

type FilterName = "set" | "league" | "range" | "course" | "ageGroup" | "sex";
type FilterChanges = Partial<Record<FilterName, string>>;

// The Times and Cuts filters live in the URL, next to ?tab=, so the cut set
// carries over between the two tabs. A new choice shows right away while the
// server loads its numbers.
export function useMeetsFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [chosen, setChosen] = useOptimistic(
    {},
    (current: FilterChanges, changes: FilterChanges) => ({
      ...current,
      ...changes,
    }),
  );

  // The current page with some filters changed and the rest kept, including
  // choices that are still loading.
  function hrefWith(changes: FilterChanges & { tab?: string }): string {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    for (const [name, value] of Object.entries({ ...chosen, ...changes })) {
      params.set(name, value);
    }
    return `${pathname}?${params.toString()}`;
  }

  function change(changes: FilterChanges) {
    startTransition(() => {
      setChosen(changes);
      router.push(hrefWith(changes), { scroll: false });
    });
  }

  return { change, chosen, hrefWith, isPending };
}
