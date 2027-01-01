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
import { presetSettings } from "../services/preset-policy";
import { publicErrorMessage } from "../services/public-error.server";
import { resourceChoices, validatePreset } from "../services/resources.server";
import { storageReady } from "../services/storage.server";
import { adminContext, demo } from "../services/tenant.server";
import { Panel, Shell, SubmitButton } from "../ui";

const kinds = [
  "presets",
  "catalogs",
  "terms",
  "certificates",
  "setup",
  "privacy",
] as const;
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { shop, scopes } = await adminContext(
    request,
    params.kind === "privacy" ? "owner" : "read",
  );
  const kind = z.enum(kinds).safeParse(params.kind);
  if (!kind.success) throw new Response("Not found", { status: 404 });
  const p = new URL(request.url).searchParams;
  const page = Math.max(
    1,
    Math.min(10000, Math.floor(Number(p.get("page")) || 1)),
  );
  let choices: Awaited<ReturnType<typeof resourceChoices>> | null = null;
  if (["presets", "catalogs", "terms", "setup"].includes(kind.data)) {
    try {
      choices = await resourceChoices(shop.domain);
    } catch {
      /* Readiness is unavailable. */
    }
  }
  const presets =
    kind.data === "presets"
      ? await db.approvalPreset.findMany({
          where: { shopId: shop.id },
          orderBy: { createdAt: "desc" },
        })
      : [];
  const docs =
    kind.data === "certificates"
      ? await db.document.findMany({
          where: { application: { shopId: shop.id } },
          include: { application: { select: { id: true, business: true } } },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * 50,
          take: 51,
        })
      : [];
  const heartbeat =
    kind.data === "setup"
      ? await db.workerHeartbeat.findUnique({
          where: { id: "wholesale-worker" },
        })
      : null;
  const storage = kind.data === "setup" ? await storageReady() : false;
  const privacy =
    kind.data === "privacy"
      ? await db.privacyRequest.findMany({
          where: { shopId: shop.id },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : [];
  return {
    kind: kind.data,
    choices,
    presets,
    docs: docs.slice(0, 50),
    more: docs.length > 50,
    page,
    heartbeat,
    storage,
    scopes,
    demo,
    privacy,
  };
}
export async function action({ request, params }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "owner");
  if (params.kind !== "presets")
    throw new Response("Not found", { status: 404 });
  const f = await request.formData();
  try {
    if (f.get("intent") === "disable") {
      const id = z.string().uuid().parse(f.get("id"));
      const result = await db.approvalPreset.updateMany({
        where: { id, shopId: shop.id },
        data: { enabled: false },
      });
      if (!result.count) throw new Error("Preset unavailable");
      await db.auditEvent.create({
        data: { shopId: shop.id, actor, action: "preset.disabled", entity: id },
      });
    } else if (f.get("intent") === "create") {
      const name = z.string().trim().min(2).max(100).parse(f.get("name"));
      const settings = presetSettings.parse({
        terms: f.get("terms"),
        catalog: f.get("catalog"),
        role: f.get("role"),
        tax: f.get("tax"),
        shippingEdit: f.get("shippingEdit") === "yes" ? "yes" : "",
        requireEvidence: f.get("requireEvidence") === "yes",
        requireReferences: f.get("requireReferences") === "yes",
      });
      await validatePreset(shop.domain, settings);
      await db.$transaction(async (tx) => {
        const p = await tx.approvalPreset.create({
          data: { shopId: shop.id, name, settings },
        });
        await tx.auditEvent.create({
          data: {
            shopId: shop.id,
            actor,
            action: "preset.created",
            entity: p.id,
          },
        });
      });
    } else throw new Error("Invalid action");
    return { ok: true };
  } catch (e) {
    return {
      error: publicErrorMessage(e, "Preset could not be saved"),
    };
  }
}
export default function Resources() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const { kind, choices } = data;
  return (
    <Shell
      title="Shopify resources"
      subtitle="Manage approval references and installation readiness."
    >
      <Panel>
        <nav className="resource-nav">
          {kinds.map((k) => (
            <Link
              key={k}
              to={"/app/resources/" + k}
              aria-current={kind === k ? "page" : undefined}
            >
              {k}
            </Link>
          ))}
        </nav>
      </Panel>
      {result && (
        <p role="status">{"error" in result ? result.error : "Saved."}</p>
      )}
      {kind === "presets" && (
        <Panel>
          <h2>Approval presets</h2>
          {data.presets.map((p) => (
            <div key={p.id}>
              <h3>
                {p.name} · {p.enabled ? "Enabled" : "Disabled"}
              </h3>
              <p>{JSON.stringify(p.settings)}</p>
              {p.enabled && (
                <Form method="post">
                  <input type="hidden" name="id" value={p.id} />
                  <button name="intent" value="disable">
                    Disable preset
                  </button>
                </Form>
              )}
            </div>
          ))}
          {choices?.supported ? (
            <Form method="post">
              <input type="hidden" name="intent" value="create" />
              <label>
                Preset name
                <input name="name" required />
              </label>
              <label>
                Terms
                <select name="terms" required>
                  <option value="">Select terms</option>
                  {choices.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Catalog or market
                <select name="catalog" required>
                  <option value="">Select resource</option>
                  {choices.catalogs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Contact role
                <select name="role">
                  <option>Ordering only</option>
                  <option>Location admin</option>
                </select>
              </label>
              <label>
                Tax treatment
                <select name="tax">
                  <option value="taxable">Taxable</option>
                  <option value="exempt">Exempt</option>
                </select>
              </label>
              {["shippingEdit", "requireEvidence", "requireReferences"].map(
                (k, i) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      name={k}
                      value="yes"
                      style={{ width: "auto" }}
                    />{" "}
                    {
                      [
                        "Allow shipping edits",
                        "Require reviewed evidence",
                        "Require trade references",
                      ][i]
                    }
                  </label>
                ),
              )}
              <SubmitButton>Create preset</SubmitButton>
            </Form>
          ) : (
            <p>Supported Shopify resources are required to create presets.</p>
          )}
        </Panel>
      )}
      {kind === "catalogs" && (
        <Panel>
          <h2>Markets and catalogs</h2>
          {!choices ? (
            <p>Shopify resources are unavailable.</p>
          ) : (
            <>
              <p>
                Plan · {choices.plan} · Available market assignments ·{" "}
                {choices.capacity === null
                  ? "Direct assignment supported"
                  : choices.capacity}
              </p>
              {!choices.supported && (
                <p>Native B2B is unavailable on this plan.</p>
              )}
              {choices.inventory.map((m, i) => (
                <div key={i}>
                  <h3>
                    {m.name} · {m.status}
                  </h3>
                  {m.catalogs.map((c) => (
                    <p key={c.id}>
                      {c.title} · {c.status} · {c.id}
                    </p>
                  ))}
                </div>
              ))}
              <h3>Available approval choices</h3>
              {choices.catalogs.map((c) => (
                <p key={c.id}>
                  {c.title} · {c.id}
                </p>
              ))}
              {!choices.catalogs.length && (
                <p>
                  No eligible assignments. Review market membership and active
                  catalog capacity in Shopify.
                </p>
              )}
            </>
          )}
        </Panel>
      )}
      {kind === "terms" && (
        <Panel>
          <h2>Native payment terms</h2>
          {choices?.terms.map((t) => (
            <p key={t.id}>
              {t.name} · {t.id}
            </p>
          ))}
          {!choices?.terms.length && <p>No terms available from Shopify.</p>}
          <Link to="/app/resources/presets">Manage approval presets</Link>
        </Panel>
      )}
      {kind === "certificates" && (
        <Panel>
          <h2>Certificate vault</h2>
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Document</th>
                <th>Review</th>
                <th>Scan</th>
                <th>Expiry</th>
              </tr>
            </thead>
            <tbody>
              {data.docs.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link to={"/app/applications/" + d.application.id}>
                      {d.application.business}
                    </Link>
                  </td>
                  <td>{d.name}</td>
                  <td>{d.review}</td>
                  <td>{d.scanStatus}</td>
                  <td>
                    {d.expiresAt
                      ? new Date(d.expiresAt).toLocaleDateString()
                      : "None"}{" "}
                    · {d.expiryState}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.docs.length && <p>No documents.</p>}
          {data.page > 1 && (
            <Link to={"?page=" + (data.page - 1)}>Previous</Link>
          )}{" "}
          {data.more && <Link to={"?page=" + (data.page + 1)}>Next</Link>}
        </Panel>
      )}
      {kind === "setup" && (
        <Panel>
          <h2>Setup readiness</h2>
          <p>
            Environment · {data.demo ? "Demonstration" : "Shopify embedded"}
          </p>
          <p>Shopify resources · {choices ? choices.plan : "Unavailable"}</p>
          <p>
            Native B2B ·{" "}
            {choices?.supported ? "Available" : "Unavailable or unverified"}
          </p>
          <p>Staff scopes · {data.scopes.join(", ") || "None"}</p>
          <p>Storage · {data.storage ? "Reachable" : "Unavailable"}</p>
          <p>
            Worker ·{" "}
            {data.heartbeat &&
            Date.now() - new Date(data.heartbeat.seenAt).getTime() < 90000
              ? "Online"
              : "No recent heartbeat"}
          </p>
          <p>
            App proxy and theme block · Confirm installation in Shopify theme
            editor.
          </p>
          <p>
            Protected customer data · Confirm approval in the Shopify developer
            dashboard.
          </p>
        </Panel>
      )}
      {kind === "privacy" && (
        <Panel>
          <h2>Customer data requests</h2>
          <p>
            Prepare a tenant scoped export for review before fulfilling the
            request through Shopify.
          </p>
          {data.privacy.map((p) => (
            <div key={p.id}>
              <p>
                Request {p.requestId} ·{" "}
                {p.email || "Customer email unavailable"} ·{" "}
                {p.preparedAt ? "Prepared" : "Pending"}
              </p>
              {p.email && (
                <Form
                  method="post"
                  action={"/app/privacy/" + p.id}
                  reloadDocument
                >
                  <SubmitButton>Download request data</SubmitButton>
                </Form>
              )}
            </div>
          ))}
          {!data.privacy.length && <p>No customer data requests.</p>}
        </Panel>
      )}
    </Shell>
  );
}
