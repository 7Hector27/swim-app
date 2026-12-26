import { permanentRedirect } from "next/navigation";

// The dedicated progress route moved into the swimmer page (tabs). This
// handler keeps old bookmarks and any emailed links working by issuing a
// 308 to /dashboard/swimmers/[id] with the query string preserved so
// `?tab=…` deep links still land on the right tab.
interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ParentSwimmerProgressRedirect({ params, searchParams }: Props) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, item);
    } else if (value !== undefined) {
      query.set(key, value);
    }
  }
  const queryString = query.toString();
  permanentRedirect(`/dashboard/swimmers/${id}${queryString ? `?${queryString}` : ""}`);
}
