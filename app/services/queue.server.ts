import type { Prisma } from "@prisma/client";
export function queueFilter(
  shopId: string,
  p: URLSearchParams,
): Prisma.ApplicationWhereInput {
  const q = (p.get("q") || "").slice(0, 100),
    status = (p.get("status") || "").slice(0, 50);
  const country = p.get("country") || "",
    reviewer = (p.get("reviewer") || "").slice(0, 100),
    evidence = p.get("evidence");
  const date = (s: string | null) =>
    s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
      ? new Date(s)
      : undefined;
  const from = date(p.get("from")),
    to = date(p.get("to"));
  return {
    shopId,
    ...(q
      ? {
          OR: [
            { business: { contains: q, mode: "insensitive" } },
            { reference: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(status ? { status } : {}),
    ...(/^[A-Z]{2}$/.test(country) ? { country } : {}),
    ...(reviewer ? { reviewer } : {}),
    ...(evidence === "pending"
      ? { documents: { some: { review: "Pending" } } }
      : evidence === "none"
        ? { documents: { none: {} } }
        : evidence === "reviewed"
          ? { documents: { some: {}, every: { review: "Reviewed" } } }
          : {}),
    ...(from || to
      ? {
          createdAt: {
            gte: from,
            lte: to ? new Date(to.getTime() + 86400000 - 1) : undefined,
          },
        }
      : {}),
  };
}
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
