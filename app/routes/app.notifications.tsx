import {
  Form,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import {
  renderTemplate,
  templateKinds,
  templates,
  templateSchema,
  validTemplate,
} from "../services/templates";
import { adminContext } from "../services/tenant.server";
import { Panel, Shell } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const messages = await db.outbox.findMany({
    where: { shopId: shop.id, kind: { in: [...templateKinds, "test-email"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return {
    templates: templates(shop.settings),
    messages: messages.map((m) => ({
      id: m.id,
      kind: m.kind,
      delivered: m.delivered,
      createdAt: m.createdAt,
    })),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "owner");
  const f = await request.formData(),
    kind = z.enum(templateKinds).safeParse(f.get("kind"));
  if (!kind.success) return { error: "Invalid template" };
  const t = templateSchema.safeParse(
    Object.fromEntries(
      ["subject", "text", "html"].map((k) => [k, String(f.get(k) || "")]),
    ),
  );
  if (!t.success || !Object.values(t.data).every(validTemplate))
    return { error: "Invalid template or variable" };
  if (f.get("intent") === "preview") {
    const values = {
      verificationUrl: "https://example.test/verify",
      outcome: "Approved",
      reference: "WG-EXAMPLE",
    };
    return { preview: renderTemplate(t.data.text, values) };
  }
  if (f.get("intent") === "test") {
    const email = z.email().safeParse(f.get("email"));
    if (!email.success) return { error: "Enter a valid email" };
    await db.outbox.create({
      data: {
        shopId: shop.id,
        kind: "test-email",
        key: crypto.randomUUID(),
        payload: {
          email: email.data,
          templateKind: kind.data,
          template: t.data,
        },
      },
    });
    return { ok: true };
  }
  await db.$transaction([
    db.shop.update({
      where: { id: shop.id },
      data: {
        settings: {
          ...(shop.settings as object),
          templates: { ...templates(shop.settings), [kind.data]: t.data },
        },
      },
    }),
    db.auditEvent.create({
      data: {
        shopId: shop.id,
        actor,
        action: "notification.template.updated",
        entity: kind.data,
      },
    }),
  ]);
  return { ok: true };
}
export default function Notifications() {
  const data = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <Shell
      title="Notifications"
      subtitle="Manage delivery templates and inspect the queue."
    >
      {result && (
        <p role="status">
          {"error" in result
            ? result.error
            : "preview" in result
              ? result.preview
              : "Saved or queued."}
        </p>
      )}
      {templateKinds.map((kind) => (
        <Panel key={kind}>
          <h2>{kind}</h2>
          <Form method="post">
            <input type="hidden" name="kind" value={kind} />
            <label>
              Subject
              <input
                name="subject"
                defaultValue={data.templates[kind].subject}
                required
              />
            </label>
            <label>
              Plain text
              <textarea
                name="text"
                defaultValue={data.templates[kind].text}
                required
              />
            </label>
            <label>
              HTML
              <textarea name="html" defaultValue={data.templates[kind].html} />
            </label>
            <p>
              Variables:{" "}
              {
                "{{verificationUrl}}, {{responseUrl}}, {{outcome}}, {{reference}}"
              }
            </p>
            <label>
              Test recipient
              <input name="email" type="email" />
            </label>
            <button name="intent" value="save">
              Save
            </button>
            <button name="intent" value="preview">
              Preview text
            </button>
            <button name="intent" value="test">
              Queue test
            </button>
          </Form>
        </Panel>
      ))}
      <Panel>
        <h2>Recent deliveries</h2>
        {data.messages.map((m) => (
          <p key={m.id}>
            {m.kind} · {m.delivered ? "Delivered" : "Pending"} ·{" "}
            {new Date(m.createdAt).toLocaleString()}
          </p>
        ))}
      </Panel>
    </Shell>
  );
}
