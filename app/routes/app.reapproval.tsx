import {
  Form,
  Link,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { evidenceUsable } from "../services/storage.server";
import { adminContext } from "../services/tenant.server";
import { Panel, Shell, SubmitButton } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const requests = await db.reapprovalRequest.findMany({
    where: { application: { shopId: shop.id } },
    include: {
      application: { select: { id: true, business: true, documents: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const drift = await db.companySync.findMany({
    where: { drift: true, application: { shopId: shop.id } },
    include: { application: { select: { id: true, business: true } } },
  });
  return { requests, drift };
}
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "decide");
  const f = await request.formData(),
    id = String(f.get("id") || ""),
    notes = String(f.get("notes") || "").trim();
  if (!notes) return { error: "Review notes required" };
  await db.$transaction(async (tx) => {
    const r = await tx.reapprovalRequest.findFirst({
      where: { id, state: "Open", application: { shopId: shop.id } },
    });
    if (!r) throw new Response("Not found", { status: 404 });
    const old = await tx.document.findUnique({ where: { id: r.documentId } });
    const replacements = await tx.document.findMany({
      where: {
        applicationId: r.applicationId,
        review: "Reviewed",
        id: { not: r.documentId },
        expiresAt: {
          gt: new Date(Math.max(Date.now(), old?.expiresAt?.getTime() || 0)),
        },
      },
    });
    const replacement = replacements.find((d) =>
      evidenceUsable(d.scanStatus, shop.domain),
    );
    if (!replacement)
      throw new Response(
        "A reviewed replacement with a later expiry is required",
        { status: 409 },
      );
    await tx.reapprovalRequest.update({
      where: { id },
      data: { state: "Resolved", resolvedAt: new Date() },
    });
    if (old)
      await tx.document.update({
        where: { id: old.id },
        data: {
          review: "Superseded",
          reviewedBy: actor,
          reviewedAt: new Date(),
        },
      });
    await tx.decision.create({
      data: {
        applicationId: r.applicationId,
        actor,
        outcome: "Reapproval reviewed",
        settings: { notes, replacement: replacement.id },
      },
    });
    await tx.auditEvent.create({
      data: {
        shopId: shop.id,
        actor,
        action: "reapproval.resolved",
        entity: id,
      },
    });
  });
  return { ok: true };
}
export default function Reapproval() {
  const { requests: rows, drift } = useLoaderData<typeof loader>();
  return (
    <Shell
      title="Reapproval"
      subtitle="Review accounts with expiring evidence."
    >
      <Panel>
        <h2>Review requests</h2>
        {rows.map((r) => (
          <div key={r.id}>
            <p>
              <Link to={"/app/applications/" + r.application.id}>
                {r.application.business}
              </Link>{" "}
              · {r.state}
            </p>
            {r.state === "Open" && (
              <Form method="post">
                <input type="hidden" name="id" value={r.id} />
                <label>
                  Review notes
                  <input name="notes" required />
                </label>
                <SubmitButton>Resolve after reviewing replacement</SubmitButton>
              </Form>
            )}
          </div>
        ))}
        {!rows.length && <p>No reapproval requests.</p>}
      </Panel>
      <Panel>
        <h2>Shopify configuration changes</h2>
        {drift.map((d) => (
          <p key={d.applicationId}>
            <Link to={"/app/companies/" + d.application.id}>
              {d.application.business}
            </Link>{" "}
            · Review required
          </p>
        ))}
        {!drift.length && <p>No configuration changes awaiting review.</p>}
      </Panel>
    </Shell>
  );
}
