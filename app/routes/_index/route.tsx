import { redirect, type LoaderFunctionArgs } from "react-router";
import { demo } from "../../services/tenant.server";
export async function loader({ request }: LoaderFunctionArgs) {
  if (demo) return redirect("/app");
  const { authenticate } = await import("../../shopify.server");
  await authenticate.admin(request);
  return redirect("/app");
}
export default function Index() {
  return null;
}
