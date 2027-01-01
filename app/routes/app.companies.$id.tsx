import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import {
  acknowledgeDrift,
  commercialSettings,
  proposeChange,
  reconcileChange,
  reviewChange,
  syncCompany,
} from "../services/companies.server";
import { options } from "../services/options.server";
import { publicErrorMessage } from "../services/public-error.server";
import { adminContext, demo } from "../services/tenant.server";
import { Panel, Shell, SubmitButton } from "../ui";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const app = await db.application.findFirst({
    where: { id: params.id, shopId: shop.id, status: "Active" },
    include: {
      workflow: true,
      decisions: { orderBy: { createdAt: "desc" } },
      documents: true,
      changes: { orderBy: { createdAt: "desc" } },
      companySync: true,
    },
  });
  if (!app?.workflow?.remoteId)
    throw new Response("Not found", { status: 404 });
  let sync: Awaited<ReturnType<typeof syncCompany>> | null = null;
  let terms: { id: string; name: string }[] = [];
  try {
    sync = await syncCompany(app.id, shop.id);
    terms = demo
      ? [
          { id: "demo:net30", name: "Net 30" },
          { id: "demo:net60", name: "Net 60" },
        ]
      : (await options(shop.domain)).paymentTermsTemplates;
  } catch {
    // Keep the local history available when Shopify cannot be reached.
  }
  return { app, sync, terms, demo };
}
export async function action({ request, params }: ActionFunctionArgs) {
  const { shop, actor, scopes } = await adminContext(request, "commercial");
  const f = await request.formData();
  const intent = String(f.get("intent") || "");
  try {
    if (intent === "acknowledge") {
      await acknowledgeDrift(
        shop.id,
        params.id!,
        actor,
        String(f.get("fingerprint") || ""),
        String(f.get("note") || ""),
      );
    } else if (intent === "propose") {
      const settings = commercialSettings.parse({
        terms: f.get("terms"),
        shippingEdit: f.get("shippingEdit") === "yes",
        checkoutToDraft: f.get("checkoutToDraft") === "yes",
        taxExempt: f.get("taxExempt") === "yes",
        roleId: String(f.get("roleId") || ""),
      });
      await proposeChange(
        shop.id,
        params.id!,
        actor,
        String(f.get("location") || ""),
        settings,
        String(f.get("reason") || ""),
      );
    } else {
      const id = z.string().uuid().parse(f.get("changeId"));
      const owned = await db.commercialChange.findFirst({
        where: {
          id,
          applicationId: params.id,
          application: { shopId: shop.id },
        },
      });
      if (!owned) throw new Error("Change unavailable");
      if (intent === "approve" || intent === "reject")
        await reviewChange(shop.id, id, actor, scopes, intent === "approve");
      else if (intent === "reconcile")
        await reconcileChange(shop.id, id, actor);
      else throw new Error("Invalid action");
    }
    return { ok: true };
  } catch (e) {
    return {
      error: publicErrorMessage(e, "Change could not be recorded"),
    };
  }
}
export default function Company() {
  const { app, sync, terms, demo } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const choices = [...terms, { id: "PAY_NOW", name: "Pay now" }];
  const open = app.changes.some((c) =>
    ["Proposed", "Approved", "Applying", "Repair required"].includes(c.state),
  );
  return (
    <Shell
      title={app.business}
      subtitle={demo ? "Demonstration company" : "Shopify company record"}
    >
      {result && <p role="status">{result.error || "Change recorded."}</p>}
      <Panel>
        <h2>Account overview</h2>
        <p>Shopify resource · {app.workflow?.remoteId}</p>
        <p>
          Last synchronized ·{" "}
          {sync
            ? new Date(sync.sync.syncedAt).toLocaleString()
            : app.companySync
              ? new Date(app.companySync.syncedAt).toLocaleString()
              : "Never"}
        </p>
        {!sync && (
          <p role="alert">
            Current Shopify configuration could not be verified. Changes are
            unavailable.
          </p>
        )}
        {sync?.sync.drift && (
          <>
            <p role="alert">
              Configuration changed since the last synchronization. Review the
              current values.
            </p>
            {sync.sync.previousSnapshot && (
              <details>
                <summary>Previous configuration</summary>
                <pre>{JSON.stringify(sync.sync.previousSnapshot, null, 2)}</pre>
              </details>
            )}
            <Form method="post">
              <input type="hidden" name="intent" value="acknowledge" />
              <input
                type="hidden"
                name="fingerprint"
                value={sync.fingerprint}
              />
              <label>
                Review notes
                <input name="note" required minLength={5} maxLength={2000} />
              </label>
              <SubmitButton>
                Record review of current configuration
              </SubmitButton>
            </Form>
          </>
        )}
        <Link to={"/app/applications/" + app.id}>Application and evidence</Link>
      </Panel>
      <Panel>
        <h2>Locations and purchasing</h2>
        {sync?.snapshot.locations.map((l) => (
          <div key={l.id}>
            <h3>{l.name}</h3>
            <p>
              Terms · {choices.find((t) => t.id === l.terms)?.name || l.terms}
            </p>
            <p>Catalogs · {l.catalogs.join(", ") || "None"}</p>
            <p>
              Tax exempt · {l.taxExempt ? "Yes" : "No"} · Shipping editing ·{" "}
              {l.shippingEdit ? "Allowed" : "Disabled"} · Order review ·{" "}
              {l.checkoutToDraft ? "Required" : "Disabled"}
            </p>
            <p>
              Roles ·{" "}
              {sync.snapshot.roles
                .filter((r) => r.location === l.id)
                .map((r) => r.role)
                .join(", ") || "None"}
            </p>
            {!open && (
              <Form method="post">
                <input type="hidden" name="intent" value="propose" />
                <input type="hidden" name="location" value={l.id} />
                <label>
                  Payment terms
                  <select name="terms" defaultValue={l.terms}>
                    {choices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Primary contact permission
                  <select
                    name="roleId"
                    defaultValue={
                      sync.snapshot.roles.find((r) => r.location === l.id)
                        ?.role || "NONE"
                    }
                  >
                    <option value="NONE">No purchasing permission</option>
                    {sync.snapshot.availableRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="shippingEdit"
                    value="yes"
                    defaultChecked={l.shippingEdit}
                  />{" "}
                  Allow shipping address editing
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="checkoutToDraft"
                    value="yes"
                    defaultChecked={l.checkoutToDraft}
                  />{" "}
                  Require order review
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="taxExempt"
                    value="yes"
                    defaultChecked={l.taxExempt}
                  />{" "}
                  Tax exempt
                </label>
                <label>
                  Reason for proposed change
                  <input
                    name="reason"
                    required
                    minLength={5}
                    maxLength={2000}
                  />
                </label>
                <SubmitButton>Propose change</SubmitButton>
              </Form>
            )}
          </div>
        ))}
      </Panel>
      <Panel>
        <h2>Commercial change history</h2>
        {app.changes.map((c) => (
          <div key={c.id}>
            <h3>{c.state}</h3>
            <p>
              {c.reason} · Requested by {c.requestedBy}
            </p>
            <p>Previous · {JSON.stringify(c.previous)}</p>
            <p>Proposed · {JSON.stringify(c.proposed)}</p>
            {c.approvedBy && <p>Reviewed by {c.approvedBy}</p>}
            {c.error && <p role="alert">{c.error}</p>}
            {c.state === "Proposed" && (
              <Form method="post">
                <input type="hidden" name="changeId" value={c.id} />
                <button name="intent" value="approve">
                  Approve change
                </button>
                <button name="intent" value="reject">
                  Reject change
                </button>
              </Form>
            )}
            {c.state === "Repair required" && (
              <Form method="post">
                <input type="hidden" name="changeId" value={c.id} />
                <button name="intent" value="reconcile">
                  Verify repaired change
                </button>
              </Form>
            )}
          </div>
        ))}
        {!app.changes.length && <p>No commercial changes recorded.</p>}
      </Panel>
      <Panel>
        <h2>Approval history</h2>
        {app.decisions.map((d) => (
          <p key={d.id}>
            {d.outcome} · {d.actor} · {new Date(d.createdAt).toLocaleString()}
          </p>
        ))}
      </Panel>
    </Shell>
  );
}
