import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { formAction, formLoader } from "../services/form-route.server";
// Resource route: Shopify authenticates the proxy signature; submissions also require a single-use token.
export async function loader({ request }: LoaderFunctionArgs) {
  return Response.json(await formLoader(request, false), {
    headers: { "Cache-Control": "no-store" },
  });
}
export async function action({ request }: ActionFunctionArgs) {
  const result = await formAction(request, false);
  return Response.json(result, {
    status: "error" in result ? 400 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
