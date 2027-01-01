import "dotenv/config";
import { randomBytes } from "node:crypto";
import db from "../app/db.server";
import { storeEvidence } from "../app/services/storage.server";
if (
  process.env.WHOLESALE_DEMO !== "true" ||
  process.env.NODE_ENV === "production"
)
  throw new Error("Demo seeding requires development demo mode");
const names = [
  "Cedar & Coast Supply",
  "Northline Mercantile",
  "Atlas Paper Works",
  "Juniper Trade Co",
  "Harbor Loom",
  "Fieldstone Goods",
  "Oakridge Wholesale",
  "Copper Finch",
  "Westhaven Supply",
  "Mesa House",
  "Brook & Birch",
  "Slate Market",
];
for (const plan of ["Basic", "Plus", "Unsupported"]) {
  const domain =
    plan === "Basic" ? "demo.invalid" : plan.toLowerCase() + ".demo.invalid";
  const shop = await db.shop.upsert({
    where: { domain },
    create: {
      domain,
      settings: {
        plan,
        assignments: [
          { catalogActive: true, marketActive: true },
          { catalogActive: true, marketActive: true },
        ],
      },
    },
    update: {},
  });
  if (await db.application.count({ where: { shopId: shop.id } })) continue;
  for (let i = 0; i < 30; i++) {
    const business =
      names[i % names.length] +
      (i >= 12 ? " Branch " + (Math.floor(i / 12) + 1) : "");
    const status =
      i < 12
        ? "Active"
        : i < 17
          ? "Submitted"
          : i < 21
            ? "Under review"
            : i < 24
              ? "Information requested"
              : i < 27
                ? "Rejected"
                : "Provisioning failed";
    const app = await db.application.create({
      data: {
        shopId: shop.id,
        reference: "WG-" + randomBytes(6).toString("hex").toUpperCase(),
        business,
        country: i % 3 === 0 ? "CA" : "US",
        email: "buyer" + i + "@example.test",
        status,
        emailVerified: i % 4 !== 0,
        createdAt: new Date(Date.now() - i * 86400000),
        payload: {
          business,
          country: i % 3 === 0 ? "CA" : "US",
          firstName: "Morgan",
          lastName: "Lee",
          email: "buyer" + i + "@example.test",
          address: "100 Market Street",
          consent: true,
          terms: "Net 30",
          volume: "$5,000–$10,000",
        },
      },
    });
    if (status === "Active")
      await db.workflow.create({
        data: {
          applicationId: app.id,
          step: "VERIFIED",
          state: "COMPLETE",
          remoteId: "demo:company:" + app.id,
        },
      });
  }
}
// Fictional PDF evidence for expiry and reapproval demonstrations.
function samplePdf() {
  const text =
    "BT /F1 16 Tf 50 750 Td (DEMO - Fictional resale certificate) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + text.length + " >>\nstream\n" + text + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  const start = Buffer.byteLength(pdf);
  pdf += "xref\n0 6\n0000000000 65535 f \n";
  offsets
    .slice(1)
    .forEach((n) => (pdf += String(n).padStart(10, "0") + " 00000 n \n"));
  pdf += "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF";
  return new File([pdf], "fictional-certificate.pdf", {
    type: "application/pdf",
  });
}
const apps = await db.application.findMany({
  where: {
    status: "Active",
    shop: {
      domain: {
        in: ["demo.invalid", "plus.demo.invalid", "unsupported.demo.invalid"],
      },
    },
    documents: { none: {} },
  },
  take: 15,
  orderBy: { createdAt: "asc" },
});
for (const [i, app] of apps.entries()) {
  const evidence = await storeEvidence(samplePdf(), app.shopId);
  await db.document.create({
    data: {
      applicationId: app.id,
      ...evidence,
      name: "Fictional resale certificate.pdf",
      review: "Reviewed",
      expiresAt: new Date(Date.now() + (i % 3 === 0 ? -5 : 14) * 86400000),
    },
  });
}
await db.$disconnect();
