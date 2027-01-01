import type { HeadersFunction, LoaderFunctionArgs } from "react-router";

import { boundary } from "@shopify/shopify-app-react-router/server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { authenticate } = await import("../shopify.server");
  await authenticate.admin(request);

  return null;
};

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
