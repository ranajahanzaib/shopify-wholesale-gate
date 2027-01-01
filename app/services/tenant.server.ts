import db from "../db.server";
export const demo =
  process.env.WHOLESALE_DEMO === "true" &&
  process.env.NODE_ENV !== "production";
export async function demoShop(request?: Request) {
  if (!demo) throw new Response("Not found", { status: 404 });
  const selected =
    request?.headers
      .get("cookie")
      ?.match(/(?:^|; )wg-demo-tenant=(basic|plus|unsupported)(?:;|$)/)?.[1] ||
    "basic";
  const domain =
    selected === "basic" ? "demo.invalid" : selected + ".demo.invalid";
  return db.shop.upsert({ where: { domain }, create: { domain }, update: {} });
}
export async function adminContext(request: Request, permission = "read") {
  if (demo) {
    const shop = await demoShop(request);
    return {
      shop,
      actor: "demo-owner",
      scopes: [
        "write_companies",
        "write_products",
        "write_markets",
        "read_customers",
      ],
    };
  }
  const { authenticate } = await import("../shopify.server");
  const { session } = await authenticate.admin(request);
  const shop = await db.shop.upsert({
    where: { domain: session.shop },
    create: { domain: session.shop },
    update: { installed: true },
  });
  const scopes = (session.onlineAccessInfo?.associated_user_scope || "")
    .split(",")
    .filter(Boolean);
  const actor = String(session.onlineAccessInfo?.associated_user?.id ?? "");
  if (!actor)
    throw new Response("Online staff session required", { status: 403 });
  const user = await db.merchantUser.findUnique({
    where: { shopId_staffId: { shopId: shop.id, staffId: actor } },
  });
  if (!user && session.onlineAccessInfo?.associated_user?.account_owner) {
    await db.merchantUser.upsert({
      where: { shopId_staffId: { shopId: shop.id, staffId: actor } },
      create: { shopId: shop.id, staffId: actor, role: "Owner" },
      update: {},
    });
    return { shop, actor, scopes };
  }
  if (
    !user ||
    (permission === "owner" && user.role !== "Owner") ||
    (permission === "decide" && !["Owner", "Reviewer"].includes(user.role)) ||
    (permission === "review" &&
      !["Owner", "Reviewer", "Finance"].includes(user.role)) ||
    (permission === "commercial" && !["Owner", "Finance"].includes(user.role))
  )
    throw new Response("Access denied", { status: 403 });
  return { shop, actor, scopes };
}

export function canProvision(scopes: string[], catalog: string) {
  const needed = [
    "write_companies",
    "read_customers",
    catalog.includes("|") ? "write_markets" : "write_products",
  ];
  return needed.every(
    (s) =>
      scopes.includes(s) ||
      (s === "read_customers" && scopes.includes("write_customers")),
  );
}
