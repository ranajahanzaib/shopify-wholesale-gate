import db from "../db.server";
export async function limit(shopId: string, kind: string, max: number) {
  const minute = Math.floor(Date.now() / 60000);
  const row = await db.rateLimit.upsert({
    where: { shopId_bucket: { shopId, bucket: kind + ":" + minute } },
    create: {
      shopId,
      bucket: kind + ":" + minute,
      count: 1,
      expiresAt: new Date((minute + 2) * 60000),
    },
    update: { count: { increment: 1 } },
  });
  if (row.count > max)
    throw new Response("Too many requests", {
      status: 429,
      headers: { "Retry-After": "60" },
    });
}
export async function boundedForm(request: Request, max = 5500000) {
  if (Number(request.headers.get("content-length") || 0) > max)
    throw new Response("Request too large", { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) throw new Response("Missing body", { status: 400 });
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new Response("Request too large", { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  return new Response(bytes, {
    headers: { "Content-Type": request.headers.get("content-type") || "" },
  }).formData();
}
