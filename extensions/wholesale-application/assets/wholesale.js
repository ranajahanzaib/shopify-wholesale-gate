document.querySelectorAll(".wg-form").forEach((root) => {
  const form = root.querySelector("form");
  const steps = [...form.querySelectorAll(":scope > fieldset")];
  const back = root.querySelector(".wg-back");
  const next = root.querySelector(".wg-next");
  const error = root.querySelector(".wg-error");
  const progress = root.querySelector(".wg-upload");
  const locations = root.querySelector(".wg-locations");
  const path = root.dataset.wgEndpoint;
  const groups = {
    collectBusinessDetails: ["businessType", "yearsInBusiness", "tradingName", "registration", "industry", "website"],
    collectContactDetails: ["phone", "jobTitle", "purchasingResponsibility"],
    collectPurchasingDetails: ["purchasingMethod", "productCategories", "purchasingFrequency", "purchasingNotes"],
    collectCertificateDetails: ["vatNumber", "certificateJurisdiction", "certificateNumber", "certificateIssued"],
  };
  let step = 0;
  next.disabled = true;
  root.querySelector(".wg-add").onclick = () => {
    if (locations.children.length >= 5) return;
    const fragment = root.querySelector(".wg-location-template").content.cloneNode(true);
    fragment.querySelector(".wg-remove").onclick = (event) => event.target.closest("fieldset").remove();
    locations.append(fragment);
  };
  function show() {
    steps.forEach((el, i) => { el.hidden = i !== step; el.disabled = i !== step; });
    root.querySelector(".wg-progress").textContent = "Step " + (step + 1) + " of " + steps.length;
    back.hidden = step === 0;
    next.textContent = step === steps.length - 1 ? "Submit application" : "Continue";
    error.textContent = "";
    if (step === steps.length - 1) {
      const review = root.querySelector(".wg-review");
      review.replaceChildren();
      steps.forEach((el) => el.querySelectorAll("input,textarea").forEach((input) => {
        if (input.name && input.value && input.name !== "consent" && !input.disabled) {
          const line = document.createElement("p");
          const label = input.closest("label")?.textContent.trim() || input.name;
          line.textContent = label + ": " + (input.type === "file" ? input.files[0]?.name || "" : input.value);
          review.append(line);
        }
      }));
    }
  }
  function upload(data) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", path);
      xhr.responseType = "json";
      xhr.setRequestHeader("Accept", "application/json");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) progress.value = Math.round(event.loaded / event.total * 100);
      };
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300 && xhr.response?.reference
        ? resolve(xhr.response) : reject(Error(xhr.response?.error || "Submission failed"));
      xhr.onerror = () => reject(Error("Connection failed. Please try again."));
      xhr.timeout = 60000;
      xhr.ontimeout = () => reject(Error("Submission timed out. Please check before retrying."));
      xhr.send(data);
    });
  }
  back.onclick = () => { if (step > 0) { step--; show(); } };
  form.addEventListener("invalid", (event) => {
    error.textContent = "Check the highlighted field. " + event.target.validationMessage;
  }, true);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (step < steps.length - 1) { step++; show(); return; }
    next.disabled = true;
    back.disabled = true;
    progress.hidden = false;
    progress.value = 0;
    try {
      const response = await fetch(path + "?mode=token", { headers: { Accept: "application/json" } });
      if (!response.ok) throw Error("Application service unavailable");
      const { token } = await response.json();
      steps.forEach((el) => { el.disabled = false; });
      const data = new FormData(form);
      data.set("token", token);
      data.set("additionalLocations", JSON.stringify([...locations.children].map((el) =>
        Object.fromEntries([...el.querySelectorAll("[data-key]")].map((input) => [input.dataset.key, input.value])))));
      steps.forEach((el, i) => { el.disabled = i !== step; });
      const body = await upload(data);
      const receipt = document.createElement("p");
      receipt.setAttribute("role", "status");
      receipt.textContent = "Application received: " + body.reference + ". Check your email to verify your contact. Submission does not constitute approval.";
      form.replaceWith(receipt);
    } catch (err) {
      error.textContent = err.message;
      next.disabled = false;
      back.disabled = false;
    } finally { progress.hidden = true; }
  });
  show();
  if (!path?.startsWith("/apps/") || path.includes("?")) {
    error.textContent = "Application path is unavailable.";
    return;
  }
  fetch(path + "?mode=token", { headers: { Accept: "application/json" } })
    .then((response) => { if (!response.ok) throw Error(); return response.json(); })
    .then(({ policy, challengeSiteKey }) => {
      root.querySelector(".wg-consent").textContent = policy.consentText;
      root.querySelector(".wg-privacy").textContent = policy.privacyNotice;
      form.elements.taxNumber.required = policy.requireTax;
      form.elements.certificate.required = policy.requireTax;
      form.elements.supplierName.required = policy.requireReferences;
      form.elements.supplierContact.required = policy.requireReferences;
      if (challengeSiteKey) {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.onload = () => window.turnstile.render(root.querySelector(".wg-challenge"), {
          sitekey: challengeSiteKey, action: "wholesale_apply", appearance: "interaction-only",
        });
        script.onerror = () => { error.textContent = "Verification could not load. Reload to try again."; };
        document.head.append(script);
      }
      Object.entries(groups).forEach(([group, names]) => {
        if (policy[group] !== false) return;
        names.forEach((name) => {
          const input = form.elements[name];
          if (input) { input.disabled = true; input.closest("label").hidden = true; }
        });
      });
      next.disabled = false;
    }).catch(() => { error.textContent = "Application settings unavailable. Reload to try again."; });
});
