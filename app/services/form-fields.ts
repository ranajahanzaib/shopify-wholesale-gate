export const optionalFieldGroups = {
  collectBusinessDetails: [
    "businessType",
    "yearsInBusiness",
    "tradingName",
    "registration",
    "industry",
    "website",
  ],
  collectContactDetails: ["phone", "jobTitle", "purchasingResponsibility"],
  collectPurchasingDetails: [
    "purchasingMethod",
    "productCategories",
    "purchasingFrequency",
    "purchasingNotes",
  ],
  collectCertificateDetails: [
    "vatNumber",
    "certificateJurisdiction",
    "certificateNumber",
    "certificateIssued",
  ],
} as const;

const profileLabels: Record<string, string> = {
  business: "Registered legal name",
  tradingName: "Trading name",
  registration: "Registration number",
  industry: "Industry",
  website: "Website",
  businessType: "Business type",
  yearsInBusiness: "Years in business",
  country: "Country",
  firstName: "First name",
  lastName: "Last name",
  email: "Business email",
  phone: "Business phone",
  jobTitle: "Job title",
  purchasingResponsibility: "Purchasing responsibility",
  locationName: "Location name",
  address: "Billing address",
  city: "City",
  postalCode: "Postal code",
  zone: "State or province",
  billingCountry: "Billing country",
  shipping: "Shipping address",
  shippingCity: "Shipping city",
  shippingPostal: "Shipping postal code",
  shippingZone: "Shipping state",
  shippingCountry: "Shipping country",
  additionalLocations: "Additional locations",
  volume: "Estimated monthly volume",
  terms: "Requested payment terms",
  purchasingMethod: "Purchasing method",
  productCategories: "Product categories",
  purchasingFrequency: "Purchasing frequency",
  purchasingNotes: "Purchasing notes",
  taxNumber: "Tax registration number",
  vatNumber: "VAT number",
  certificateJurisdiction: "Certificate jurisdiction",
  certificateNumber: "Certificate number",
  certificateIssued: "Certificate issue date",
  references: "Trade references",
  supplierName: "Supplier name",
  supplierContact: "Supplier contact",
  supplierRelationship: "Business relationship",
  supplierNotes: "Reference notes",
};

function readableLabel(key: string) {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function applicationProfileFields(payload: Record<string, unknown>) {
  const keys = [...Object.keys(profileLabels), ...Object.keys(payload)];
  return [...new Set(keys)].flatMap((key) => {
    const value = payload[key];
    if (
      key === "consent" ||
      value == null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    )
      return [];
    const display = Array.isArray(value)
      ? value
          .map((entry) =>
            typeof entry === "object" && entry !== null
              ? Object.entries(entry)
                  .filter(([, v]) => v !== "" && v != null)
                  .map(
                    ([k, v]) =>
                      (profileLabels[k] || readableLabel(k)) + ": " + String(v),
                  )
                  .join(" · ")
              : String(entry),
          )
          .join("\n")
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
    return [
      { key, label: profileLabels[key] || readableLabel(key), value: display },
    ];
  });
}
