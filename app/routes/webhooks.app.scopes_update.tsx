import type { ActionFunctionArgs } from "react-router";

export async function action({ request }: ActionFunctionArgs) {
  const { authenticate } = await import("../shopify.server");
  const { shop, payload } = await authenticate.webhook(request);
  const current = (payload as { current?: string[] }).current;
  if (Array.isArray(current)) {
    const { sessionStorage } = await import("../shopify.server");
    const sessions = await sessionStorage.findSessionsByShop(shop);
    for (const session of sessions) {
      session.scope = current.join(",");
      await sessionStorage.storeSession(session);
    }
  }
  return new Response();
}
