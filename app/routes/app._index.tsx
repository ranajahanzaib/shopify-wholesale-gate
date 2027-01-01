import {
  Form,
  Link,
  useLoaderData,
  type LoaderFunctionArgs,
} from "react-router";
import db from "../db.server";
import { formatDecisionTime } from "../services/metrics";
import { adminContext, demo } from "../services/tenant.server";
import { Panel, Shell, Status, SubmitButton } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const range = new URL(request.url).searchParams.get("range") || "30";
  const days = ["7", "30", "90"].includes(range) ? Number(range) : 30;
  const since = new Date(Date.now() - days * 86400000);
  const month = new Date();
  month.setUTCDate(1);
  month.setUTCHours(0, 0, 0, 0);
  const [
    rows,
    groups,
    decisions,
    approvedMonth,
    expiring,
    trend,
    upcoming,
    activity,
    reviews,
  ] = await Promise.all([
    db.application.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    db.application.groupBy({
      by: ["status"],
      where: { shopId: shop.id },
      _count: true,
    }),
    db.$queryRaw<
      { approved: bigint; rejected: bigint; seconds: number | null }[]
    >`SELECT
      COUNT(*) FILTER (WHERE d.outcome='Approved') AS approved,
      COUNT(*) FILTER (WHERE d.outcome='Rejected') AS rejected,
      AVG(EXTRACT(EPOCH FROM (d."createdAt" - a."createdAt")))::float8 AS seconds
      FROM "Decision" d JOIN "Application" a ON a.id=d."applicationId"
      WHERE a."shopId"=${shop.id} AND d."createdAt">=${since} AND d.outcome IN ('Approved','Rejected')`,
    db.decision.count({
      where: {
        application: { shopId: shop.id },
        outcome: "Approved",
        createdAt: { gte: month },
      },
    }),
    db.document.count({
      where: {
        application: { shopId: shop.id, status: "Active" },
        expiresAt: {
          gte: new Date(),
          lte: new Date(Date.now() + 30 * 86400000),
        },
      },
    }),
    db.$queryRaw<
      { day: Date; count: bigint }[]
    >`SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS count
      FROM "Application" WHERE "shopId"=${shop.id} AND "createdAt">=${since}
      GROUP BY 1 ORDER BY 1`,
    db.document.findMany({
      where: {
        application: { shopId: shop.id, status: "Active" },
        expiresAt: { not: null, lte: new Date(Date.now() + 60 * 86400000) },
      },
      include: { application: { select: { id: true, business: true } } },
      orderBy: { expiresAt: "asc" },
      take: 8,
    }),
    db.workflow.findMany({
      where: { application: { shopId: shop.id } },
      include: { application: { select: { id: true, business: true } } },
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
    db.reapprovalRequest.count({
      where: { state: "Open", application: { shopId: shop.id } },
    }),
  ]);
  const d = decisions[0],
    total = Number(d.approved) + Number(d.rejected);
  return {
    rows,
    groups,
    demo,
    days,
    approvedMonth,
    expiring,
    rate: total ? Math.round((Number(d.approved) / total) * 100) : null,
    decisionTime: formatDecisionTime(d.seconds),
    trend: trend.map((t) => ({
      day: t.day.toISOString().slice(0, 10),
      count: Number(t.count),
    })),
    upcoming,
    activity,
    reviews,
  };
}
export default function Overview() {
  const {
    rows,
    groups,
    demo,
    days,
    approvedMonth,
    expiring,
    rate,
    decisionTime,
    trend,
    upcoming,
    activity,
    reviews,
  } = useLoaderData<typeof loader>();
  const count = (s: string) => groups.find((g) => g.status === s)?._count || 0;
  return (
    <Shell
      title="Overview"
      subtitle="Your wholesale operations at a glance."
      action={
        <Link className="primary" to={demo ? "/apply" : "/app/applications"}>
          {demo ? "Open trade form" : "View applications"}
        </Link>
      }
    >
      <Form method="get" className="range">
        <label>
          Decision period{" "}
          <select name="range" defaultValue={String(days)}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
        <SubmitButton>Apply</SubmitButton>
      </Form>
      <div className="metrics">
        {[
          ["Awaiting review", count("Submitted") + count("Under review")],
          ["Approved this month", approvedMonth],
          ["Average decision time", decisionTime],
          ["Expiring certificates", expiring],
          ["Approval rate", rate === null ? "—" : rate + "%"],
        ].map(([label, value]) => (
          <div className="metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>
              {label === "Approval rate" || label === "Average decision time"
                ? "Selected period"
                : label === "Expiring certificates"
                  ? "Next 30 days"
                  : "Current workspace"}
            </small>
          </div>
        ))}
      </div>
      <Panel>
        <div className="panelhead">
          <div>
            <h2>Application pipeline</h2>
            <p>Current distribution by status</p>
          </div>
        </div>
        {groups.map((g) => (
          <div className="barrow" key={g.status}>
            <span>{g.status}</span>
            <div className="track">
              <i
                style={{
                  width:
                    (g._count /
                      Math.max(
                        1,
                        groups.reduce((n, x) => n + x._count, 0),
                      )) *
                      100 +
                    "%",
                }}
              />
            </div>
            <b>{g._count}</b>
          </div>
        ))}
        {!groups.length && <p>No applications yet.</p>}
      </Panel>
      <Panel>
        <h2>Applications over time</h2>
        {trend.map((t) => (
          <div className="barrow" key={t.day}>
            <span>{t.day}</span>
            <div className="track" aria-hidden="true">
              <i
                style={{
                  width:
                    (t.count / Math.max(...trend.map((x) => x.count), 1)) *
                      100 +
                    "%",
                }}
              />
            </div>
            <b>{t.count}</b>
          </div>
        ))}
        {!trend.length && <p>No applications in this period.</p>}
      </Panel>
      <Panel>
        <h2>Upcoming certificate expirations</h2>
        {upcoming.map((d) => (
          <p key={d.id}>
            <Link to={"/app/applications/" + d.application.id}>
              {d.application.business}
            </Link>{" "}
            · {d.expiresAt ? new Date(d.expiresAt).toLocaleDateString() : ""}
          </p>
        ))}
        {!upcoming.length && <p>No certificates due in the next 60 days.</p>}
        <p>
          <Link to="/app/reapproval">{reviews} open reapproval requests</Link>
        </p>
      </Panel>
      <Panel>
        <h2>Recent provisioning activity</h2>
        {activity.map((w) => (
          <p key={w.id}>
            <Link to={"/app/applications/" + w.application.id}>
              {w.application.business}
            </Link>{" "}
            · {w.state} · {w.step}
          </p>
        ))}
        {!activity.length && <p>No provisioning activity yet.</p>}
      </Panel>
      {demo && (
        <p>
          <Link to="/demo-mail">Open demo mailbox →</Link>
        </p>
      )}
      <Panel>
        <div className="panelhead">
          <h2>Recent applications</h2>
          <Link to="/app/applications">View queue →</Link>
        </div>
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Reference</th>
              <th>Country</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={"/app/applications/" + r.id}>{r.business}</Link>
                </td>
                <td>{r.reference}</td>
                <td>{r.country}</td>
                <td>
                  <Status value={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </Shell>
  );
}
