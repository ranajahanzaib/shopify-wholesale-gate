import { useState } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { applicationProfileFields } from "../services/form-fields";
import { boundedForm } from "../services/limits.server";
import { options } from "../services/options.server";
import { presetSettings } from "../services/preset-policy";
import { call } from "../services/provision.server";
import { publicErrorMessage } from "../services/public-error.server";
import {
  evidenceUsable,
  removeEvidence,
  rescanEvidence,
  storeEvidence,
} from "../services/storage.server";
import { adminContext, canProvision, demo } from "../services/tenant.server";
import { decide } from "../services/workflow.server";
import { Panel, Shell, Status, SubmitButton } from "../ui";
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const app = await db.application.findFirst({
    where: { id: params.id, shopId: shop.id },
    include: { decisions: true, documents: true, workflow: true, notes: true },
  });
  if (!app) throw new Response("Not found", { status: 404 });
  let choices: {
    terms: { id: string; name: string }[];
    catalogs: { id: string; title: string }[];
    plan: string;
    error?: string;
  };
  if (demo)
    choices = {
      terms: [
        { id: "demo:net30", name: "Net 30" },
        { id: "demo:net60", name: "Net 60" },
      ],
      catalogs:
        shop.domain === "unsupported.demo.invalid"
          ? []
          : [
              {
                id: "demo:catalog",
                title:
                  shop.domain === "plus.demo.invalid"
                    ? "Trade catalog"
                    : "Trade market · Trade catalog",
              },
            ],
      plan:
        shop.domain === "unsupported.demo.invalid"
          ? "Unsupported"
          : shop.domain === "plus.demo.invalid"
            ? "Plus"
            : "Basic",
    };
  else {
    try {
      const o = await options(shop.domain);
      choices = {
        terms: o.paymentTermsTemplates,
        catalogs: o.catalogs,
        plan: o.shop.plan.publicDisplayName,
      };
    } catch {
      choices = {
        terms: [],
        catalogs: [],
        plan: "Unknown",
        error:
          "Shopify settings unavailable. Check access scopes and B2B eligibility.",
      };
    }
  }
  let existingCustomer: { id: string }[] = [];
  if (!demo) {
    try {
      const found = await call(shop.domain, "FindCustomer", {
        query: "email:" + app.email.replace(/[^a-zA-Z0-9@._+-]/g, ""),
      });
      existingCustomer = found.customers.nodes
        .filter(
          (c) =>
            c.defaultEmailAddress?.emailAddress?.toLowerCase() ===
            app.email.toLowerCase(),
        )
        .map((c) => ({ id: c.id }));
    } catch {
      /* Readiness panel reports unavailable access. */
    }
  }
  const presets = (
    await db.approvalPreset.findMany({
      where: { shopId: shop.id, enabled: true },
    })
  ).flatMap((p) => {
    const parsed = presetSettings.safeParse(p.settings);
    return parsed.success
      ? [{ id: p.id, name: p.name, settings: parsed.data }]
      : [];
  });
  return { app, choices, existingCustomer, presets };
}
export async function action({ request, params }: ActionFunctionArgs) {
  const f = await boundedForm(request);
  const { shop, actor, scopes } = await adminContext(
    request,
    ["review-document", "upload-document", "rescan-document"].includes(
      String(f.get("intent")),
    )
      ? "review"
      : "decide",
  );
  if (f.get("intent") === "note") {
    const body = String(f.get("body") || "")
      .trim()
      .slice(0, 5000);
    const app = await db.application.findFirst({
      where: { id: params.id, shopId: shop.id },
    });
    if (!app || !body) return { error: "Note required" };
    await db.applicationNote.create({
      data: { applicationId: app.id, actor, kind: "internal", body },
    });
    return { ok: true };
  }
  if (f.get("intent") === "upload-document") {
    const app = await db.application.findFirst({
      where: { id: params.id, shopId: shop.id },
    });
    const file = f.get("file"),
      expiry = new Date(String(f.get("expiry") || ""));
    if (!app || !(file instanceof File) || Number.isNaN(expiry.getTime()))
      return { error: "Valid document and expiry required" };
    let evidence: Awaited<ReturnType<typeof storeEvidence>>;
    try {
      evidence = await storeEvidence(file, shop.id);
    } catch {
      return {
        error:
          "Document could not be accepted. Check the file and scanner availability.",
      };
    }
    const category = String(f.get("category") || "Resale certificate");
    if (
      ![
        "Resale certificate",
        "VAT registration",
        "Business registration",
        "Trade license",
        "Tax exemption",
        "Other",
      ].includes(category)
    ) {
      await removeEvidence(evidence.objectKey);
      return { error: "Invalid document category" };
    }
    try {
      await db.document.create({
        data: {
          applicationId: app.id,
          ...evidence,
          category,
          name: file.name.slice(0, 200),
          expiresAt: expiry,
        },
      });
    } catch (e) {
      await removeEvidence(evidence.objectKey);
      throw e;
    }
    return { ok: true };
  }
  if (f.get("intent") === "rescan-document") {
    const doc = await db.document.findFirst({
      where: {
        id: String(f.get("documentId")),
        application: { id: params.id, shopId: shop.id },
      },
    });
    if (!doc) throw new Response("Not found", { status: 404 });
    try {
      const result = await rescanEvidence(doc.objectKey);
      if (doc.checksum && doc.checksum !== result.checksum)
        return { error: "Document checksum changed." };
      await db.document.update({
        where: { id: doc.id },
        data: {
          ...result,
          review: "Pending",
          reviewedBy: null,
          reviewedAt: null,
        },
      });
      return { ok: true };
    } catch {
      return {
        error: "Document could not be scanned. Check scanner availability.",
      };
    }
  }
  if (f.get("intent") === "review-document") {
    const doc = await db.document.findFirst({
      where: {
        id: String(f.get("documentId")),
        application: { id: params.id, shopId: shop.id },
      },
    });
    if (!doc) throw new Response("Not found", { status: 404 });
    const review = String(f.get("review") || "Reviewed");
    if (
      !["Reviewed", "Rejected", "Replacement requested", "Superseded"].includes(
        review,
      )
    )
      return { error: "Invalid review outcome" };
    if (review === "Reviewed" && !evidenceUsable(doc.scanStatus, shop.domain))
      return { error: "Scan the document before reviewing it." };
    await db.$transaction([
      db.document.update({
        where: { id: doc.id },
        data: { review, reviewedBy: actor, reviewedAt: new Date() },
      }),
      db.auditEvent.create({
        data: {
          shopId: shop.id,
          actor,
          action: "document." + review.toLowerCase().replace(/ /g, "_"),
          entity: doc.id,
        },
      }),
    ]);
    return { ok: true };
  }
  const outcome = String(f.get("outcome"));
  if (!["Approved", "Rejected", "Information requested"].includes(outcome))
    return { error: "Invalid decision" };
  if (
    outcome === "Approved" &&
    !canProvision(scopes, String(f.get("catalog") || ""))
  )
    return {
      error:
        "Your Shopify staff permissions do not allow this provisioning action.",
    };
  try {
    await decide(
      shop.id,
      params.id!,
      actor,
      outcome as "Approved" | "Rejected" | "Information requested",
      {
        ...Object.fromEntries(
          [
            "terms",
            "catalog",
            "role",
            "reviewed",
            "notes",
            "shared",
            "existingCustomer",
            "tax",
            "shippingEdit",
            "locationsReviewed",
            "presetId",
          ].map((k) => [k, String(f.get(k) || "")]),
        ),
        authorizedScopes: scopes.join(","),
      },
    );
    return { ok: true, decisionRecorded: true };
  } catch (e) {
    return { error: publicErrorMessage(e, "Decision could not be recorded") };
  }
}
export default function Review() {
  const { app, choices, existingCustomer, presets } =
      useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  const [presetId, setPresetId] = useState("");
  const preset = presets.find((p) => p.id === presetId)?.settings;
  return (
    <Shell title={app.business} subtitle={app.reference}>
      <div className="reviewgrid">
        <Panel>
          <div className="panelhead">
            <h2>Application profile</h2>
            <Status value={app.status} />
          </div>
          <p>
            Primary email: {app.email} ·{" "}
            {app.emailVerified ? "Verified" : "Unverified"}
          </p>
          <dl>
            {applicationProfileFields(
              app.payload as Record<string, unknown>,
            ).map((field) => (
              <div className="barrow" key={field.key}>
                <dt>{field.label}</dt>
                <dd style={{ whiteSpace: "pre-line" }}>{field.value}</dd>
              </div>
            ))}
          </dl>
          <h2>Documents</h2>
          {app.documents.map((d) => (
            <div key={d.id}>
              {["Clean", "Demo"].includes(d.scanStatus) ? (
                <a href={"/documents/" + d.id} target="_blank" rel="noreferrer">
                  {d.name}
                </a>
              ) : (
                <span>{d.name}</span>
              )}
              <p>
                {d.review} · {d.scanStatus}
              </p>
              {d.scanStatus === "Quarantined" && (
                <Form method="post">
                  <input type="hidden" name="intent" value="rescan-document" />
                  <input type="hidden" name="documentId" value={d.id} />
                  <SubmitButton>Scan document</SubmitButton>
                </Form>
              )}
              {
                <Form method="post">
                  <input type="hidden" name="intent" value="review-document" />
                  <input type="hidden" name="documentId" value={d.id} />
                  {d.scanStatus !== "Quarantined" && (
                    <button name="review" value="Reviewed">
                      Mark reviewed
                    </button>
                  )}
                  <button name="review" value="Rejected">
                    Reject evidence
                  </button>
                  <button name="review" value="Replacement requested">
                    Request replacement
                  </button>
                  <button name="review" value="Superseded">
                    Mark superseded
                  </button>
                </Form>
              }
            </div>
          ))}
          {!app.documents.length && <p>No documents submitted.</p>}
          <Form method="post" encType="multipart/form-data">
            <input type="hidden" name="intent" value="upload-document" />
            <label>
              Document category
              <select name="category">
                {[
                  "Resale certificate",
                  "VAT registration",
                  "Business registration",
                  "Trade license",
                  "Tax exemption",
                  "Other",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Replacement document
              <input
                type="file"
                name="file"
                accept="application/pdf,image/jpeg,image/png"
                required
              />
            </label>
            <label>
              Expiry date
              <input type="date" name="expiry" required />
            </label>
            <SubmitButton>Upload evidence</SubmitButton>
          </Form>
          <h2>Notes and responses</h2>
          {app.notes.map((n) => (
            <p key={n.id}>
              {n.kind} · {n.actor}: {n.body}
            </p>
          ))}
          <Form method="post">
            <input type="hidden" name="intent" value="note" />
            <label>
              Internal note
              <textarea name="body" required maxLength={5000} />
            </label>
            <SubmitButton>Add note</SubmitButton>
          </Form>
          <h2>Decision history</h2>
          {app.decisions.length ? (
            app.decisions.map((d) => (
              <p key={d.id}>
                {d.outcome} · {d.actor} ·{" "}
                {new Date(d.createdAt).toLocaleString()}
              </p>
            ))
          ) : (
            <p>No decisions recorded.</p>
          )}
        </Panel>
        <Panel>
          <h2>Decision panel</h2>
          <p>Review applicant claims before recording a decision.</p>
          {result?.error && (
            <p role="alert" className="error">
              {result.error}
            </p>
          )}
          {result && "ok" in result && (
            <p role="status">
              {"decisionRecorded" in result
                ? "Decision recorded."
                : "Changes saved."}
            </p>
          )}
          <Form method="post">
            <p>Plan: {choices.plan}</p>
            {choices.error && <p role="alert">{choices.error}</p>}
            <label>
              Approval preset
              <select
                name="presetId"
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
              >
                <option value="">Custom decision</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset key={presetId}>
              <legend>Purchasing settings</legend>
              <label htmlFor="terms">Payment terms</label>
              <select
                id="terms"
                name="terms"
                defaultValue={preset?.terms || ""}
              >
                <option value="">Select terms</option>
                {choices.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <label htmlFor="catalog">Catalog or B2B market</label>
              <select
                id="catalog"
                name="catalog"
                defaultValue={preset?.catalog || ""}
              >
                <option value="">Select catalog</option>
                {choices.catalogs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <label htmlFor="role">Contact role</label>
              <select id="role" name="role" defaultValue={preset?.role || ""}>
                <option value="">Select role</option>
                <option>Ordering only</option>
                <option>Location admin</option>
              </select>
              {existingCustomer.map((c) => (
                <label key={c.id}>
                  <input
                    style={{ width: "auto" }}
                    type="checkbox"
                    name="existingCustomer"
                    value={c.id}
                  />{" "}
                  Link existing customer {c.id}
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  name="shared"
                  value="yes"
                  style={{ width: "auto" }}
                />{" "}
                I confirm the selected market’s shared catalog applies to this
                location
              </label>
              <label>
                Tax treatment
                <select name="tax" defaultValue={preset?.tax || "taxable"}>
                  <option value="taxable">Taxable</option>
                  <option value="exempt">
                    Tax exempt (reviewed evidence required)
                  </option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  name="shippingEdit"
                  value="yes"
                  defaultChecked={preset?.shippingEdit === "yes"}
                  style={{ width: "auto" }}
                />{" "}
                Allow shipping address editing
              </label>
            </fieldset>
            <label>
              <input
                type="checkbox"
                name="locationsReviewed"
                value="yes"
                style={{ width: "auto" }}
              />{" "}
              Approve all listed locations with these settings
            </label>
            <label>
              <input
                type="checkbox"
                name="reviewed"
                value="yes"
                style={{ width: "auto" }}
              />{" "}
              Evidence reviewed
            </label>
            <label htmlFor="notes">Decision notes</label>
            <textarea id="notes" name="notes" />
            <div>
              {["Approved", "Information requested", "Rejected"].map((o) => (
                <button key={o} name="outcome" value={o}>
                  {o === "Approved" ? "Approve and provision" : o}
                </button>
              ))}
            </div>
          </Form>
        </Panel>
      </div>
    </Shell>
  );
}
