import {
  Form,
  useActionData,
  useSearchParams,
  type ActionFunctionArgs,
} from "react-router";
import { verify } from "../services/workflow.server";
import "./../workspace.css";
export async function action({ request }: ActionFunctionArgs) {
  const f = await request.formData();
  return { ok: await verify(String(f.get("token") || "")) };
}
export default function Verify() {
  const [params] = useSearchParams(),
    data = useActionData<typeof action>();
  return (
    <main className="public">
      <section className="panel">
        <h1>Verify your email</h1>
        {data ? (
          <p role="status">
            {data.ok
              ? "Email verified. Your application is ready for review."
              : "This link has expired or was already used."}
          </p>
        ) : (
          <Form method="post">
            <input
              type="hidden"
              name="token"
              value={params.get("token") || ""}
            />
            <button>Confirm email</button>
          </Form>
        )}
      </section>
    </main>
  );
}
