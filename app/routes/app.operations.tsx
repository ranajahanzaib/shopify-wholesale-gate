import {
  Form,
  Link,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { adminContext } from "../services/tenant.server";
import { Panel, Shell, Status, SubmitButton } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const p = new URL(request.url).searchParams;
  const page = Math.max(
    1,
    Math.min(10000, Math.floor(Number(p.get("page")) || 1)),
  );
  const date = (v: string | null) =>
    v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
      ? new Date(v)
      : undefined;
  const from = date(p.get("from")),
    to = date(p.get("to"));
  const actor = (p.get("actor") || "").slice(0, 100),
    action = (p.get("action") || "").slice(0, 100),
    entity = (p.get("entity") || "").slice(0, 200);
  const where = {
    shopId: shop.id,
    ...(actor ? { actor } : {}),
    ...(action
      ? { action: { contains: action, mode: "insensitive" as const } }
      : {}),
    ...(entity ? { entity } : {}),
    ...(from || to
      ? {
          createdAt: {
            gte: from,
            lte: to ? new Date(to.getTime() + 86400000 - 1) : undefined,
          },
        }
      : {}),
  };
  const [events, count, workflows, failed, pending] = await Promise.all([
    db.auditEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 50,
      take: 50,
    }),
    db.auditEvent.count({ where }),
    db.workflow.findMany({
      where: { application: { shopId: shop.id } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    db.outbox.findMany({
      where: { shopId: shop.id, delivered: false, attempts: { gte: 6 } },
      select: { id: true, kind: true, lastError: true, leaseUntil: true },
      take: 100,
    }),
    db.outbox.count({
      where: { shopId: shop.id, delivered: false, attempts: { lt: 6 } },
    }),
  ]);
  const next = new URLSearchParams(p);
  next.set("page", String(page + 1));
  return {
    events,
    workflows,
    failed,
    pending,
    page,
    count,
    next: next.toString(),
    params: Object.fromEntries(p),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "owner");
  const f = await request.formData(),
    id = String(f.get("id") || "");
  const claim = await db.outbox.updateMany({
    where: {
      id,
      shopId: shop.id,
      delivered: false,
      attempts: { gte: 6 },
      OR: [{ lastError: { not: null } }, { leaseUntil: { lte: new Date() } }],
    },
    data: { attempts: 0, leaseUntil: null, lastError: null },
  });
  if (claim.count)
    await db.auditEvent.create({
      data: { shopId: shop.id, actor, action: "outbox.retry", entity: id },
    });
  return { ok: !!claim.count };
}
export default function Operations() {
  const { events, workflows, failed, pending, page, count, next, params } =
    useLoaderData<typeof loader>();
  return (
    <Shell
      title="Operations"
      subtitle="Provisioning status and audit activity."
    >
      <Panel>
        <h2>Provisioning activity</h2>
        {workflows.map((w) => (
          <div key={w.id}>
            {w.step} · <Status value={w.state} /> · {w.attempts} attempts
            {w.error && <p>{w.error}</p>}
            {w.state === "REPAIR_REQUIRED" && (
              <Form method="post" action="/app/repair">
                <input type="hidden" name="id" value={w.id} />
                {w.step !== "PREFLIGHT" && (
                  <input type="hidden" name="intent" value="reconcile" />
                )}
                <SubmitButton>
                  {w.step === "PREFLIGHT"
                    ? "Retry preflight"
                    : "Verify repaired resources"}
                </SubmitButton>
              </Form>
            )}
          </div>
        ))}
        {!workflows.length && <p>No workflows yet.</p>}
      </Panel>
      <Panel>
        <h2>Job delivery</h2>
        <p>
          {pending} pending · {failed.length} failed shown
        </p>
        {failed.map((f) => (
          <Form key={f.id} method="post">
            <input type="hidden" name="id" value={f.id} />
            <p>
              {f.kind} · {f.lastError || "Interrupted"}
            </p>
            <SubmitButton>Retry job</SubmitButton>
          </Form>
        ))}
      </Panel>
      <Panel>
        <h2>Audit log</h2>
        <Form method="get" className="formgrid">
          <label>
            Actor
            <input name="actor" defaultValue={params.actor} />
          </label>
          <label>
            Action
            <input name="action" defaultValue={params.action} />
          </label>
          <label>
            Entity ID
            <input name="entity" defaultValue={params.entity} />
          </label>
          <label>
            From
            <input name="from" type="date" defaultValue={params.from} />
          </label>
          <label>
            To
            <input name="to" type="date" defaultValue={params.to} />
          </label>
          <SubmitButton>Filter audit log</SubmitButton>
        </Form>
        {events.map((e) => (
          <p key={e.id}>
            {e.action} · {e.actor} · {e.entity} ·{" "}
            {new Date(e.createdAt).toLocaleString()}
          </p>
        ))}
        {!events.length && <p>No matching events.</p>}
        {page > 1 && (
          <Link
            to={
              "?" + new URLSearchParams({ ...params, page: String(page - 1) })
            }
          >
            Previous
          </Link>
        )}{" "}
        {page * 50 < count && <Link to={"?" + next}>Next</Link>}
      </Panel>
    </Shell>
  );
}
