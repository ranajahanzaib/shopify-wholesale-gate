import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { adminContext } from "../services/tenant.server";
import { Panel, Shell } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  const { shop } = await adminContext(request);
  const records = await db.application.findMany({
    where: { shopId: shop.id, status: "Active" },
    include: { workflow: true },
    orderBy: { business: "asc" },
  });
  return { records };
}
export default function Companies() {
  const { records } = useLoaderData<typeof loader>();
  return (
    <Shell
      title="Companies"
      subtitle="Accounts activated through WholesaleGate."
    >
      <Panel>
        <table>
          <thead>
            <tr>
              <th>Company</th>
              <th>Shopify resource</th>
              <th>Workflow</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={"/app/companies/" + r.id}>{r.business}</Link>
                </td>
                <td>{r.workflow?.remoteId || "Not synchronized"}</td>
                <td>{r.workflow?.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!records.length && <p>No activated accounts.</p>}
      </Panel>
    </Shell>
  );
}
