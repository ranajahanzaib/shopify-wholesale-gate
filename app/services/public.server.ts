import db from "../db.server";
import { demo, demoShop } from "./tenant.server";
import { randomToken, tokenHash } from "./workflow.server";
export async function publicShop(request: Request, isDemo: boolean) {
  if (isDemo) {
    if (!demo) throw new Response("Not found", { status: 404 });
    return demoShop(request);
  }
  const { authenticate } = await import("../shopify.server");
  const context = await authenticate.public.appProxy(request);
  if (!context.session?.shop)
    throw new Response("Installation unavailable", { status: 403 });
  const shop = await db.shop.findUnique({
    where: { domain: context.session.shop },
  });
  if (!shop?.installed)
    throw new Response("Installation unavailable", { status: 403 });
  return shop;
}
export async function issueForm(shopId: string) {
  const token = randomToken();
  await db.token.create({
    data: {
      shopId,
      digest: tokenHash(token),
      purpose: "form",
      payload: {},
      expiresAt: new Date(Date.now() + 1800000),
    },
  });
  return token;
}
export async function consumeForm(shopId: string, token: string) {
  const result = await db.token.updateMany({
    where: {
      shopId,
      digest: tokenHash(token),
      purpose: "form",
      used: false,
      expiresAt: { gt: new Date() },
    },
    data: { used: true },
  });
  return result.count === 1;
}
