import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { csvCell, queueFilter } from "../services/queue.server";
import { adminContext } from "../services/tenant.server";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request, "decide");
  const rows = await db.application.findMany({
    where: queueFilter(shop.id, new URL(request.url).searchParams),
    take: 10000,
    orderBy: { createdAt: "desc" },
  });
  const csv = [
    [
      "Reference",
      "Business",
      "Email",
      "Country",
      "Status",
      "Reviewer",
      "Submitted",
    ],
    ...rows.map((r) => [
      r.reference,
      r.business,
      r.email,
      r.country,
      r.status,
      r.reviewer,
      r.createdAt.toISOString(),
    ]),
  ]
    .map((r) => r.map(csvCell).join(","))
    .join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=applications.csv",
      "Cache-Control": "no-store",
    },
  });
}
