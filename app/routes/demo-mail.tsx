import { Link, useLoaderData } from "react-router";
import db from "../db.server";
import { demoShop } from "../services/tenant.server";
import { Shell } from "../ui";
export async function loader({
  request,
}: import("react-router").LoaderFunctionArgs) {
  const shop = await demoShop(request);
  const messages = await db.outbox.findMany({
    where: {
      shopId: shop.id,
      kind: { in: ["verify-email", "decision-email"] },
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return {
    messages: messages.filter((m) => !!(m.payload as { token?: string }).token),
  };
}
export default function Mail() {
  const { messages } = useLoaderData<typeof loader>();
  return (
    <Shell title="Demo mailbox" subtitle="Development only">
      <section className="panel">
        {messages.map((m) => {
          const p = m.payload as { email: string; token: string };
          return (
            <p key={m.id}>
              {p.email} ·{" "}
              <Link
                to={
                  (m.kind === "verify-email" ? "/verify" : "/respond") +
                  "?token=" +
                  encodeURIComponent(p.token)
                }
              >
                {m.kind === "verify-email"
                  ? "Verify email"
                  : "Respond to request"}
              </Link>
            </p>
          );
        })}
        {!messages.length && <p>No messages yet.</p>}
      </section>
    </Shell>
  );
}
