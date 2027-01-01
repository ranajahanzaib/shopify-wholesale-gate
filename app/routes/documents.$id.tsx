import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { downloadEvidence, evidenceUsable } from "../services/storage.server";
import { adminContext } from "../services/tenant.server";
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const doc = await db.document.findFirst({
    where: { id: params.id, application: { shopId: shop.id } },
  });
  if (!doc || !evidenceUsable(doc.scanStatus, shop.domain))
    throw new Response("Not found", { status: 404 });
  return downloadEvidence(doc.objectKey, doc.mimeType);
}
