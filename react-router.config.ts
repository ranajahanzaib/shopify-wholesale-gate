import type { Config } from "@react-router/dev/config";
const host = process.env.SHOPIFY_APP_URL
  ? new URL(process.env.SHOPIFY_APP_URL).host
  : undefined;
export default {
  ssr: true,
  allowedActionOrigins: host ? [host] : [],
} satisfies Config;
