import {
  createContext,
  createElement,
  useContext,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import "./workspace.css";
export const PolarisContext = createContext(false);
export function SubmitButton({ children }: { children: ReactNode }) {
  const polaris = useContext(PolarisContext);
  return polaris ? (
    createElement("s-button", { type: "submit", variant: "primary" }, children)
  ) : (
    <button>{children}</button>
  );
}
export function Panel({ children }: { children: ReactNode }) {
  const polaris = useContext(PolarisContext);
  return polaris ? (
    createElement("s-section", { className: "polaris-panel" }, children)
  ) : (
    <section className="panel">{children}</section>
  );
}
export function Shell({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const polaris = useContext(PolarisContext);
  if (polaris) {
    return (
      <main className="polaris-workspace">
        {createElement(
          "s-page",
          { heading: title },
          subtitle && createElement("s-paragraph", null, subtitle),
          action && <div className="polaris-action">{action}</div>,
          children,
        )}
      </main>
    );
  }
  return (
    <div className="workspace">
      <aside>
        <div className="brand">
          <span className="mark">W</span>
          <div>
            WholesaleGate<small> B2B OPERATIONS</small>
          </div>
        </div>
        <div className="navlabel">WORKSPACE</div>
        <nav>
          {[
            ["Overview", "/app"],
            ["Applications", "/app/applications"],
            ["Companies", "/app/companies"],
            ["Reapproval", "/app/reapproval"],
            ["Operations", "/app/operations"],
            ["Notifications", "/app/notifications"],
            ["Resources", "/app/resources/presets"],
            ["Settings", "/app/settings"],
          ].map(([n, p]) => (
            <Link key={p} to={p}>
              {n}
            </Link>
          ))}
        </nav>
        <div className="asidefoot">
          <span className="dot" /> Merchant workspace
        </div>
      </aside>
      <main>
        <div className="eyebrow">WHOLESALE WORKSPACE</div>
        <header>
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          {action}
        </header>
        {children}
      </main>
    </div>
  );
}
export function Status({ value }: { value: string }) {
  const polaris = useContext(PolarisContext);
  if (polaris) {
    const tone =
      value === "Active"
        ? "success"
        : value === "Rejected"
          ? "critical"
          : "info";
    return createElement("s-badge", { tone }, value);
  }
  return (
    <span
      className={
        "status " +
        (value === "Active" ? "good" : value === "Rejected" ? "bad" : "")
      }
    >
      {value}
    </span>
  );
}
