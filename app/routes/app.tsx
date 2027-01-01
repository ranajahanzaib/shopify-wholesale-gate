import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { createElement } from "react";
import { Outlet, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { adminContext, demo } from "../services/tenant.server";
import { PolarisContext } from "../ui";
export async function loader({ request }: LoaderFunctionArgs) {
  await adminContext(request);
  return { apiKey: process.env.SHOPIFY_API_KEY || "", demo };
}
export default function App() {
  const data = useLoaderData<typeof loader>();
  if (data.demo) return <Outlet />;
  const nav = createElement(
    "s-app-nav",
    null,
    createElement("s-link", { href: "/app", rel: "home" }, "Overview"),
    ...[
      ["Applications", "/app/applications"],
      ["Companies", "/app/companies"],
      ["Reapproval", "/app/reapproval"],
      ["Operations", "/app/operations"],
      ["Notifications", "/app/notifications"],
      ["Resources", "/app/resources/presets"],
      ["Settings", "/app/settings"],
    ].map(([name, href]) => createElement("s-link", { key: href, href }, name)),
  );
  return (
    <AppProvider apiKey={data.apiKey}>
      {nav}
      <PolarisContext.Provider value={true}>
        <Outlet />
      </PolarisContext.Provider>
    </AppProvider>
  );
}
export function ErrorBoundary() {
  return (
    <main>
      <h1>Unable to open workspace</h1>
      <p>Reload the page or check the app configuration.</p>
    </main>
  );
}
