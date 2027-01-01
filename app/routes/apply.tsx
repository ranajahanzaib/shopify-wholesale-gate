import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { formAction, formLoader } from "../services/form-route.server";
export const loader = ({ request }: LoaderFunctionArgs) =>
  formLoader(request, true);
export const action = ({ request }: ActionFunctionArgs) =>
  formAction(request, true);
export { default } from "../components-form";
