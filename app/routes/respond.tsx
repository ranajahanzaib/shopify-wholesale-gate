import {
  Form,
  useActionData,
  useSearchParams,
  type ActionFunctionArgs,
} from "react-router";
import { respond } from "../services/workflow.server";
import "../workspace.css";
export async function action({ request }: ActionFunctionArgs) {
  const f = await request.formData();
  return {
    ok: await respond(
      String(f.get("token") || ""),
      String(f.get("body") || ""),
    ),
  };
}
export default function Respond() {
  const [p] = useSearchParams(),
    result = useActionData<typeof action>();
  return (
    <main className="public">
      <section className="panel">
        <h1>Respond to information request</h1>
        {result ? (
          <p role="status">
            {result.ok
              ? "Response received."
              : "Link expired or response invalid."}
          </p>
        ) : (
          <Form method="post">
            <input type="hidden" name="token" value={p.get("token") || ""} />
            <label>
              Your response
              <textarea name="body" minLength={5} maxLength={5000} required />
            </label>
            <button>Send response</button>
          </Form>
        )}
      </section>
    </main>
  );
}
