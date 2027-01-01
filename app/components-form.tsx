import { useEffect, useRef, useState } from "react";
import { Form, useActionData, useLoaderData } from "react-router";
import { optionalFieldGroups } from "./services/form-fields";
import "./workspace.css";
function Challenge({ siteKey }: { siteKey: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    type Widget = {
      render: (el: HTMLElement, options: object) => string;
      remove: (id: string) => void;
    };
    const api = () => (window as unknown as { turnstile?: Widget }).turnstile;
    let widget: string | undefined;
    const render = () => {
      if (container.current && api() && !widget)
        widget = api()!.render(container.current, {
          sitekey: siteKey,
          action: "wholesale_apply",
          appearance: "interaction-only",
        });
    };
    let script = document.querySelector<HTMLScriptElement>(
      "script[data-wg-turnstile]",
    );
    if (!script) {
      script = document.createElement("script");
      script.dataset.wgTurnstile = "true";
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      document.head.append(script);
    }
    const fail = () => setFailed(true);
    script.addEventListener("load", render);
    script.addEventListener("error", fail);
    render();
    return () => {
      script?.removeEventListener("load", render);
      script?.removeEventListener("error", fail);
      if (widget) api()?.remove(widget);
    };
  }, [siteKey]);
  return (
    <>
      <div ref={container} />
      {failed && (
        <p role="alert">
          Verification could not load. Reload the page to try again.
        </p>
      )}
    </>
  );
}
const steps = [
  [
    "Business information",
    [
      ["business", "Registered legal name"],
      ["tradingName", "Trading name"],
      ["registration", "Registration number"],
      ["industry", "Industry"],
      ["website", "Website"],
      ["businessType", "Business type"],
      ["yearsInBusiness", "Years in business"],
      ["country", "Country code (ISO, e.g. US)"],
    ],
  ],
  [
    "Primary contact",
    [
      ["firstName", "First name"],
      ["lastName", "Last name"],
      ["email", "Business email"],
      ["phone", "Business phone"],
      ["jobTitle", "Job title"],
      ["purchasingResponsibility", "Purchasing responsibility"],
    ],
  ],
  [
    "Business locations",
    [
      ["address", "Billing address"],
      ["locationName", "Location name"],
      ["billingCountry", "Billing country code"],
      ["city", "City"],
      ["postalCode", "Postal code"],
      ["zone", "State or province"],
      ["shipping", "Shipping address (if different)"],
      ["shippingCity", "Shipping city"],
      ["shippingPostal", "Shipping postal code"],
      ["shippingZone", "Shipping state"],
      ["shippingCountry", "Shipping country code"],
    ],
  ],
  [
    "Purchasing information",
    [
      ["volume", "Estimated monthly volume"],
      ["terms", "Requested payment terms"],
      ["purchasingMethod", "Preferred purchasing method"],
      ["productCategories", "Expected product categories"],
      ["purchasingFrequency", "Purchasing frequency"],
      ["purchasingNotes", "Additional purchasing notes"],
    ],
  ],
  [
    "Tax information",
    [
      ["taxNumber", "Tax registration number"],
      ["vatNumber", "VAT number"],
      ["certificateJurisdiction", "Certificate jurisdiction"],
      ["certificateNumber", "Certificate number"],
      ["certificateIssued", "Certificate issue date"],
    ],
  ],
  [
    "Trade references",
    [
      ["supplierName", "Supplier name"],
      ["supplierContact", "Supplier contact"],
      ["supplierRelationship", "Business relationship"],
      ["supplierNotes", "Reference notes"],
    ],
  ],
  ["Review and submit", []],
] as const;
export default function TradeForm() {
  const { token, policy, challengeSiteKey } = useLoaderData<{
    token: string;
    challengeSiteKey: string | null;
    policy: {
      consentText: string;
      privacyNotice: string;
      requireTax: boolean;
      requireReferences: boolean;
      collectBusinessDetails: boolean;
      collectContactDetails: boolean;
      collectPurchasingDetails: boolean;
      collectCertificateDetails: boolean;
    };
  }>();
  const result = useActionData<{ reference?: string; error?: string }>();
  const [step, setStep] = useState(0),
    [values, setValues] = useState<Record<string, string>>({});
  const [locations, setLocations] = useState<Record<string, string>[]>([]);
  const hiddenFields = new Set<string>(
    Object.entries(optionalFieldGroups).flatMap(([group, fields]) =>
      policy[group as keyof typeof optionalFieldGroups] === false
        ? [...fields]
        : [],
    ),
  );
  if (result?.reference)
    return (
      <main className="public">
        <section className="panel">
          <h1>Application received</h1>
          <p>Reference: {result.reference}</p>
          <p>
            Submission does not constitute approval. Check your email to verify
            your contact.
          </p>
        </section>
      </main>
    );
  return (
    <main className="public">
      <div className="eyebrow">WHOLESALE APPLICATION</div>
      <h1>Trade account application</h1>
      <p>Tell us about your business to request wholesale access.</p>
      <p>{policy.privacyNotice}</p>
      <section className="panel">
        <p>
          Step {step + 1} of {steps.length} · {steps[step][0]}
        </p>
        <progress
          style={{ width: "100%" }}
          value={step + 1}
          max={steps.length}
        />
        <h2>{steps[step][0]}</h2>
        {result?.error && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
        <Form
          method="post"
          encType="multipart/form-data"
          onSubmit={(e) => {
            if (step < 6) {
              e.preventDefault();
              setStep(step + 1);
            }
          }}
        >
          <input type="hidden" name="token" value={token} />
          <div hidden aria-hidden="true">
            <label>
              Leave this field empty
              <input name="contactFax" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <input
            type="hidden"
            name="additionalLocations"
            value={JSON.stringify(locations)}
          />
          <div hidden={step !== 4}>
            <label htmlFor="certificate">
              Resale certificate (PDF, JPEG or PNG, up to 5 MB)
            </label>
            <input
              id="certificate"
              type="file"
              name="certificate"
              accept="application/pdf,image/jpeg,image/png"
              required={policy.requireTax && step === 4}
            />
            <label htmlFor="certificateExpiry">
              Certificate expiry, if applicable
            </label>
            <input
              id="certificateExpiry"
              name="certificateExpiry"
              type="date"
            />
          </div>
          {steps.flatMap(([, fields], i) =>
            fields.map(([key, label]) => (
              <div key={key} hidden={i !== step || hiddenFields.has(key)}>
                <label htmlFor={key}>{label}</label>
                <input
                  id={key}
                  name={key}
                  type={
                    key === "email"
                      ? "email"
                      : key === "certificateIssued"
                        ? "date"
                        : "text"
                  }
                  required={[
                    "business",
                    "country",
                    "firstName",
                    "lastName",
                    "email",
                    "address",
                    "city",
                    "postalCode",
                  ].includes(key)}
                  disabled={i > step || hiddenFields.has(key)}
                  value={values[key] || ""}
                  onChange={(e) =>
                    setValues({ ...values, [key]: e.target.value })
                  }
                />
              </div>
            )),
          )}
          {step === 2 && (
            <section>
              <h3>Additional locations</h3>
              {locations.map((loc, i) => (
                <fieldset key={i}>
                  <legend>Location {i + 2}</legend>
                  {[
                    "name",
                    "address",
                    "city",
                    "postalCode",
                    "zone",
                    "country",
                  ].map((k) => (
                    <label key={k}>
                      {k}
                      <input
                        required={k !== "zone"}
                        value={loc[k] || ""}
                        onChange={(e) =>
                          setLocations(
                            locations.map((x, j) =>
                              j === i ? { ...x, [k]: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setLocations(locations.filter((_, j) => j !== i))
                    }
                  >
                    Remove location
                  </button>
                </fieldset>
              ))}
              {locations.length < 5 && (
                <button
                  type="button"
                  onClick={() => setLocations([...locations, {}])}
                >
                  Add location
                </button>
              )}
            </section>
          )}
          {step === 6 && (
            <>
              {challengeSiteKey && <Challenge siteKey={challengeSiteKey} />}
              <dl>
                {Object.entries(values).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {locations.map((l, i) => (
                <p key={i}>
                  Additional location: {Object.values(l).join(", ")}
                </p>
              ))}
              <label>
                <input
                  style={{ width: "auto" }}
                  type="checkbox"
                  name="consent"
                  value="yes"
                  required
                />{" "}
                {policy.consentText}
              </label>
            </>
          )}
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button type="submit">
            {step === 6 ? "Submit application" : "Continue"}
          </button>
        </Form>
      </section>
    </main>
  );
}
