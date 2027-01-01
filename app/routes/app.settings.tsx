import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import { reminderDays, reminderSchema } from "../services/expiry.server";
import { formPolicy, policySchema } from "../services/form-policy.server";
import { options } from "../services/options.server";
import { retentionSchema } from "../services/retention.server";
import { adminContext, demo } from "../services/tenant.server";
import { Panel, Shell, SubmitButton } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const users = await db.merchantUser.findMany({ where: { shopId: shop.id } });
  let readiness = "Demo environment";
  if (!demo) {
    try {
      const o = await options(shop.domain);
      readiness = o.shop.plan.publicDisplayName + " · Shopify API reachable";
    } catch {
      readiness = "Shopify access unavailable. Check installation and scopes.";
    }
  }
  return {
    users,
    readiness,
    demo,
    settings: {
      ...(shop.settings as { notificationEmail?: string }),
      formPolicy: formPolicy(shop.settings),
      reviewPolicy: {
        requireEvidence: Boolean(
          (shop.settings as { reviewPolicy?: { requireEvidence?: boolean } })
            .reviewPolicy?.requireEvidence,
        ),
        requireReferences: Boolean(
          (shop.settings as { reviewPolicy?: { requireReferences?: boolean } })
            .reviewPolicy?.requireReferences,
        ),
      },
      reminderDays: reminderDays(shop.settings),
      retentionDays: retentionSchema
        .catch(null)
        .parse(
          (shop.settings as { retentionDays?: unknown }).retentionDays ?? null,
        ),
    },
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "owner");
  const f = await request.formData();
  if (f.get("intent") === "retention") {
    const raw = String(f.get("days") || "").trim();
    const days = retentionSchema.safeParse(raw ? Number(raw) : null);
    if (!days.success)
      return { error: "Enter 30 to 3650 days or leave blank to disable." };
    await db.$transaction([
      db.shop.update({
        where: { id: shop.id },
        data: {
          settings: { ...(shop.settings as object), retentionDays: days.data },
        },
      }),
      db.auditEvent.create({
        data: {
          shopId: shop.id,
          actor,
          action: "settings.retention",
          entity: shop.id,
        },
      }),
    ]);
    return { ok: true };
  }
  if (f.get("intent") === "review-policy" || f.get("intent") === "reminders") {
    const settings = shop.settings as object;
    const update =
      f.get("intent") === "review-policy"
        ? {
            reviewPolicy: {
              requireEvidence: f.get("requireEvidence") === "yes",
              requireReferences: f.get("requireReferences") === "yes",
            },
          }
        : {
            reminderDays: reminderSchema.parse(
              String(f.get("days") || "")
                .split(",")
                .map((x) => Number(x.trim())),
            ),
          };
    await db.$transaction([
      db.shop.update({
        where: { id: shop.id },
        data: { settings: { ...settings, ...update } },
      }),
      db.auditEvent.create({
        data: {
          shopId: shop.id,
          actor,
          action: "settings." + f.get("intent"),
          entity: shop.id,
        },
      }),
    ]);
    return { ok: true };
  }
  if (f.get("intent") === "policy") {
    const p = policySchema.safeParse({
      collectBusinessDetails: f.get("collectBusinessDetails") === "yes",
      collectContactDetails: f.get("collectContactDetails") === "yes",
      collectPurchasingDetails: f.get("collectPurchasingDetails") === "yes",
      collectCertificateDetails: f.get("collectCertificateDetails") === "yes",
      requireTax: f.get("requireTax") === "yes",
      requireReferences: f.get("requireReferences") === "yes",
      consentText: f.get("consentText"),
      privacyNotice: f.get("privacyNotice"),
    });
    if (!p.success) return { error: "Invalid form policy." };
    await db.shop.update({
      where: { id: shop.id },
      data: { settings: { ...(shop.settings as object), formPolicy: p.data } },
    });
    return { ok: true };
  }
  if (f.get("intent") === "email") {
    const email = z.email().safeParse(f.get("notificationEmail"));
    if (!email.success) return { error: "Enter a valid notification email." };
    await db.shop.update({
      where: { id: shop.id },
      data: {
        settings: {
          ...(shop.settings as object),
          notificationEmail: email.data,
        },
      },
    });
    return { ok: true };
  }
  if (demo && f.get("intent") === "switch") {
    const tenant = String(f.get("tenant"));
    if (!["basic", "plus", "unsupported"].includes(tenant))
      return { error: "Invalid tenant" };
    return redirect("/app", {
      headers: {
        "Set-Cookie":
          "wg-demo-tenant=" + tenant + "; Path=/; HttpOnly; SameSite=Lax",
      },
    });
  }
  const parsed = z
    .object({
      staffId: z.string().regex(/^\d+$/),
      role: z.enum(["Reviewer", "Finance", "Viewer"]),
    })
    .safeParse(Object.fromEntries(f));
  if (!parsed.success)
    return { error: "Enter a valid Shopify staff ID and role." };
  if (parsed.data.staffId === actor)
    return { error: "You cannot change your own owner access." };
  const existing = await db.merchantUser.findUnique({
    where: {
      shopId_staffId: { shopId: shop.id, staffId: parsed.data.staffId },
    },
  });
  if (existing?.role === "Owner")
    return { error: "Owner permissions cannot be changed here." };
  await db.$transaction([
    db.merchantUser.upsert({
      where: {
        shopId_staffId: { shopId: shop.id, staffId: parsed.data.staffId },
      },
      create: { shopId: shop.id, ...parsed.data },
      update: { role: parsed.data.role },
    }),
    db.auditEvent.create({
      data: {
        shopId: shop.id,
        actor,
        action: "staff.permissions.updated",
        entity: parsed.data.staffId,
      },
    }),
  ]);
  return { ok: true };
}
export default function Settings() {
  const { users, readiness, demo, settings } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <Shell
      title="Settings"
      subtitle="Installation readiness and workspace access."
    >
      <Panel>
        <h2>Privacy and retention</h2>
        <p>
          Automatically delete rejected and withdrawn applications after the
          selected period. Active accounts are excluded.
        </p>
        <Form method="post">
          <input type="hidden" name="intent" value="retention" />
          <label>
            Retention days, blank to disable
            <input
              type="number"
              min="30"
              max="3650"
              name="days"
              defaultValue={settings.retentionDays ?? ""}
            />
          </label>
          <SubmitButton>Save retention policy</SubmitButton>
        </Form>
      </Panel>
      <Panel>
        <h2>Approval requirements</h2>
        <Form method="post">
          <input type="hidden" name="intent" value="review-policy" />
          <label>
            <input
              style={{ width: "auto" }}
              type="checkbox"
              name="requireEvidence"
              value="yes"
              defaultChecked={settings.reviewPolicy.requireEvidence}
            />{" "}
            Require reviewed evidence
          </label>
          <label>
            <input
              style={{ width: "auto" }}
              type="checkbox"
              name="requireReferences"
              value="yes"
              defaultChecked={settings.reviewPolicy.requireReferences}
            />{" "}
            Require trade references
          </label>
          <SubmitButton>Save requirements</SubmitButton>
        </Form>
      </Panel>
      <Panel>
        <h2>Certificate reminders</h2>
        <Form method="post">
          <input type="hidden" name="intent" value="reminders" />
          <label>
            Days before expiry, separated by commas
            <input
              name="days"
              defaultValue={settings.reminderDays.join(", ")}
              required
            />
          </label>
          <SubmitButton>Save reminder schedule</SubmitButton>
        </Form>
      </Panel>
      <Panel>
        <h2>Shopify connection</h2>
        <p>{readiness}</p>
        <p>
          Native B2B, protected customer data and plan eligibility must be
          enabled in Shopify.
        </p>
      </Panel>
      <Panel>
        <h2>Application form</h2>
        <Form method="post">
          <input type="hidden" name="intent" value="policy" />
          {(
            [
              ["collectBusinessDetails", "Collect optional business details"],
              ["collectContactDetails", "Collect optional contact details"],
              [
                "collectPurchasingDetails",
                "Collect optional purchasing details",
              ],
              [
                "collectCertificateDetails",
                "Collect optional certificate details",
              ],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                name={key}
                value="yes"
                defaultChecked={settings.formPolicy[key]}
              />{" "}
              {label}
            </label>
          ))}
          <label>
            <input
              style={{ width: "auto" }}
              type="checkbox"
              name="requireTax"
              value="yes"
              defaultChecked={settings.formPolicy.requireTax}
            />{" "}
            Require tax registration and certificate
          </label>
          <label>
            <input
              style={{ width: "auto" }}
              type="checkbox"
              name="requireReferences"
              value="yes"
              defaultChecked={settings.formPolicy.requireReferences}
            />{" "}
            Require trade references
          </label>
          <label>
            Consent text
            <textarea
              name="consentText"
              defaultValue={settings.formPolicy.consentText}
              required
            />
          </label>
          <label>
            Privacy notice
            <textarea
              name="privacyNotice"
              defaultValue={settings.formPolicy.privacyNotice}
            />
          </label>
          <SubmitButton>Save form policy</SubmitButton>
        </Form>
      </Panel>
      <Panel>
        <h2>Merchant notifications</h2>
        <Form method="post">
          <input type="hidden" name="intent" value="email" />
          <label>
            Reminder email
            <input
              name="notificationEmail"
              type="email"
              defaultValue={settings.notificationEmail}
              required
            />
          </label>
          <SubmitButton>Save email</SubmitButton>
        </Form>
      </Panel>
      <Panel>
        <h2>Staff permissions</h2>
        <p>Grant access using the authenticated Shopify staff ID.</p>
        {users.map((u) => (
          <p key={u.id}>
            {u.staffId} · {u.role}
          </p>
        ))}
        {result && <p role="status">{result.error || "Permissions saved."}</p>}
        <Form method="post">
          <label htmlFor="staffId">Shopify staff ID</label>
          <input id="staffId" name="staffId" required />
          <label htmlFor="role">Role</label>
          <select id="role" name="role">
            <option>Reviewer</option>
            <option>Finance</option>
            <option>Viewer</option>
          </select>
          <SubmitButton>Save permissions</SubmitButton>
        </Form>
      </Panel>
      {demo && (
        <Panel>
          <h2>Development tools</h2>
          <Form method="post">
            <input type="hidden" name="intent" value="switch" />
            <label>
              Demo tenant
              <select name="tenant">
                <option value="basic">Basic</option>
                <option value="plus">Plus</option>
                <option value="unsupported">Unsupported</option>
              </select>
            </label>
            <SubmitButton>Switch tenant</SubmitButton>
          </Form>
          <p>
            <a href="/demo-mail">Open demo mailbox</a>
          </p>
        </Panel>
      )}
    </Shell>
  );
}
