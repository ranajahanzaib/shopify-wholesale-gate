import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
export async function action({ request }: ActionFunctionArgs) {
  const { authenticate } = await import("../shopify.server");
  const { shop } = await authenticate.webhook(request);
  await db.shop.updateMany({
    where: { domain: shop },
    data: { installed: false },
  });
  const { sessionStorage } = await import("../shopify.server");
  const sessions = await sessionStorage.findSessionsByShop(shop);
  await sessionStorage.deleteSessions(sessions.map((s) => s.id));
  return new Response();
}
