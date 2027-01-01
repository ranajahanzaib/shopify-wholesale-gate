import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { queueFilter } from "../services/queue.server";
import { adminContext, demo } from "../services/tenant.server";
import { Panel, Shell, Status, SubmitButton } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop, actor } = await adminContext(request);
  const p = new URL(request.url).searchParams;
  const page = Math.max(
    1,
    Math.min(10000, Math.floor(Number(p.get("page")) || 1)),
  );
  const where = queueFilter(shop.id, p);
  const [rows, total, views, users] = await Promise.all([
    db.application.findMany({
      where,
      include: { documents: { select: { review: true, scanStatus: true } } },
      orderBy: { createdAt: p.get("sort") === "oldest" ? "asc" : "desc" },
      skip: (page - 1) * 25,
      take: 25,
    }),
    db.application.count({ where }),
    db.savedView.findMany({ where: { shopId: shop.id, actor } }),
    db.merchantUser.findMany({ where: { shopId: shop.id } }),
  ]);
  return {
    rows,
    total,
    page,
    views,
    users,
    demo,
    query: p.toString(),
    params: Object.fromEntries(p),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "decide");
  const f = await request.formData();
  if (f.get("intent") === "view") {
    const name = String(f.get("name") || "")
      .trim()
      .slice(0, 80);
    const query = String(f.get("query") || "").slice(0, 1500);
    if (!name) return { error: "View name required" };
    await db.savedView.upsert({
      where: { shopId_actor_name: { shopId: shop.id, actor, name } },
      create: { shopId: shop.id, actor, name, query },
      update: { query },
    });
  } else if (f.get("intent") === "assign") {
    const ids = f.getAll("ids").map(String),
      reviewer = String(f.get("reviewer") || "");
    if (!ids.length || ids.length > 25)
      return { error: "Select applications on this page" };
    if (
      reviewer !== "demo-owner" &&
      !(await db.merchantUser.findUnique({
        where: { shopId_staffId: { shopId: shop.id, staffId: reviewer } },
      }))
    )
      return { error: "Reviewer unavailable" };
    await db.$transaction(async (tx) => {
      const count = await tx.application.count({
        where: { id: { in: ids }, shopId: shop.id },
      });
      if (count !== ids.length)
        throw new Response("Invalid selection", { status: 403 });
      await tx.application.updateMany({
        where: { id: { in: ids }, shopId: shop.id },
        data: { reviewer },
      });
      await tx.auditEvent.create({
        data: {
          shopId: shop.id,
          actor,
          action: "reviewer.assigned",
          entity: ids.join(","),
        },
      });
    });
  }
  return { ok: true };
}
export default function Queue() {
  const { rows, total, page, views, users, query, params, demo } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const next = (n: number) => {
    const p = new URLSearchParams(query);
    p.set("page", String(n));
    return "?" + p;
  };
  return (
    <Shell
      title="Applications"
      subtitle="Review and manage trade account requests."
    >
      {result?.error && <p role="alert">{result.error}</p>}
      <Panel>
        <Form method="get" className="formgrid">
          <label>
            Business search
            <input name="q" defaultValue={params.q} />
          </label>
          <label>
            Status
            <select name="status" defaultValue={params.status || ""}>
              <option value="">All statuses</option>
              {[
                "Submitted",
                "Under review",
                "Information requested",
                "Provisioning pending",
                "Provisioning failed",
                "Active",
                "Rejected",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Country code
            <input name="country" maxLength={2} defaultValue={params.country} />
          </label>
          <label>
            Evidence
            <select name="evidence" defaultValue={params.evidence || ""}>
              <option value="">All evidence</option>
              <option value="pending">Pending review</option>
              <option value="reviewed">Reviewed</option>
              <option value="none">None</option>
            </select>
          </label>
          <label>
            Reviewer
            <input name="reviewer" defaultValue={params.reviewer} />
          </label>
          <label>
            Sort
            <select name="sort" defaultValue={params.sort || "newest"}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <label>
            From
            <input name="from" type="date" defaultValue={params.from} />
          </label>
          <label>
            To
            <input name="to" type="date" defaultValue={params.to} />
          </label>
          <SubmitButton>Apply filters</SubmitButton>
        </Form>
        <Form method="post">
          <input type="hidden" name="intent" value="view" />
          <input type="hidden" name="query" value={query} />
          <label>
            View name
            <input name="name" required />
          </label>
          <SubmitButton>Save view</SubmitButton>
        </Form>
        {views.map((v) => (
          <p key={v.id}>
            <Link to={"?" + v.query}>{v.name}</Link>
          </p>
        ))}
      </Panel>
      <Panel>
        <div className="panelhead">
          <h2>Review queue</h2>
          <span>{total} applications</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Select</th>
              <th>Business</th>
              <th>Reference</th>
              <th>Country</th>
              <th>Primary contact</th>
              <th>Requested terms</th>
              <th>Evidence</th>
              <th>Status</th>
              <th>Reviewer</th>
              <th>Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <input
                    aria-label={"Select " + r.business}
                    type="checkbox"
                    name="ids"
                    value={r.id}
                    form="assign"
                    style={{ width: "auto" }}
                  />
                </td>
                <td>
                  <Link to={r.id}>{r.business}</Link>
                </td>
                <td>{r.reference}</td>
                <td>{r.country}</td>
                <td>{r.email}</td>
                <td>
                  {String(
                    (r.payload as Record<string, unknown>).terms ||
                      "Not specified",
                  )}
                </td>
                <td>
                  {!r.documents.length
                    ? "None"
                    : r.documents.every(
                          (d) =>
                            d.review === "Reviewed" &&
                            d.scanStatus !== "Quarantined",
                        )
                      ? "Reviewed"
                      : "Pending"}
                </td>
                <td>
                  <Status value={r.status} />
                </td>
                <td>{r.reviewer || "Unassigned"}</td>
                <td>{new Date(r.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>No matching applications.</p>}
        <Form method="post" id="assign">
          <input type="hidden" name="intent" value="assign" />
          <label>
            Assign reviewer
            <select name="reviewer">
              {demo && <option value="demo-owner">Demo owner</option>}
              {users
                .filter((u) => ["Owner", "Reviewer"].includes(u.role))
                .map((u) => (
                  <option key={u.id} value={u.staffId}>
                    {u.staffId} · {u.role}
                  </option>
                ))}
            </select>
          </label>
          <SubmitButton>Assign selected</SubmitButton>
        </Form>
        <p>
          {page > 1 && <Link to={next(page - 1)}>Previous · </Link>}
          {page * 25 < total && <Link to={next(page + 1)}>Next →</Link>}
        </p>
        <p>
          <a href={"/app/export?" + query}>Export filtered CSV</a>
        </p>
      </Panel>
    </Shell>
  );
}
