import "dotenv/config";
import nodemailer from "nodemailer";
import { PgBoss } from "pg-boss";
import { z } from "zod";
import db from "../app/db.server";
import { applyChange, syncCompany } from "../app/services/companies.server";
import { checkExpiry } from "../app/services/expiry.server";
import { publishPending } from "../app/services/outbox-relay.server";
import { provision } from "../app/services/provision.server";
import { enforceRetention } from "../app/services/retention.server";
import {
  renderTemplate,
  templates,
  templateSchema,
} from "../app/services/templates";
const boss = new PgBoss({ connectionString: process.env.DATABASE_URL! });
const queue = "wholesale-outbox";
const transport = nodemailer.createTransport(
  process.env.SMTP_URL || "smtp://127.0.0.1:1025",
);
await boss.start();
async function heartbeat() {
  await db.workerHeartbeat.upsert({
    where: { id: "wholesale-worker" },
    create: { id: "wholesale-worker" },
    update: { seenAt: new Date() },
  });
}
await heartbeat();
const heartbeatTimer = setInterval(
  () => void heartbeat().catch(() => console.error("Worker heartbeat failed")),
  30000,
);
await boss.createQueue(queue);
await boss.work<{ id: string }>(
  queue,
  { localConcurrency: 4, pollingIntervalSeconds: 1 },
  async (jobs) => {
    for (const job of jobs) {
      const event = await db.outbox.findUnique({ where: { id: job.data.id } });
      if (!event || event.delivered) continue;
      const shop = await db.shop.findUnique({ where: { id: event.shopId } });
      if (!shop?.installed) continue;
      const lease = await db.outbox.updateMany({
        where: {
          id: event.id,
          delivered: false,
          attempts: { lt: 6 },
          OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
        },
        data: {
          attempts: { increment: 1 },
          leaseUntil: new Date(Date.now() + 15 * 60000),
          queuedAt: null,
          lastError: null,
        },
      });
      if (!lease.count) continue;
      try {
        if (event.kind === "provision") {
          const p = z
            .object({ applicationId: z.string() })
            .parse(event.payload);
          const app = await db.application.findFirst({
            where: { id: p.applicationId, shopId: shop.id },
          });
          if (app) await provision(app.id);
        } else if (event.kind === "company-sync") {
          const p = z
            .object({ applicationId: z.string() })
            .parse(event.payload);
          const app = await db.application.findFirst({
            where: { id: p.applicationId, shopId: shop.id, status: "Active" },
          });
          if (app) await syncCompany(app.id, shop.id);
        } else if (event.kind === "commercial-change") {
          const p = z.object({ changeId: z.string() }).parse(event.payload);
          await applyChange(p.changeId, shop.id);
        } else if (
          process.env.WHOLESALE_DEMO === "true" &&
          process.env.NODE_ENV !== "production" &&
          shop.domain.endsWith(".invalid") &&
          !process.env.SMTP_URL &&
          ["verify-email", "account-ready", "decision-email"].includes(
            event.kind,
          )
        ) {
          // Demo messages remain visible in the local mailbox.
        } else if (
          event.kind === "verify-email" ||
          event.kind === "account-ready" ||
          event.kind === "decision-email"
        ) {
          const p = z
            .object({
              email: z.email(),
              token: z.string().optional(),
              outcome: z.string().optional(),
            })
            .parse(event.payload);
          const base = process.env.PUBLIC_APP_URL || "http://localhost:3000";
          const link =
            p.token && event.kind === "verify-email"
              ? base + "/verify?token=" + encodeURIComponent(p.token)
              : "";
          const responseUrl =
            p.token && event.kind === "decision-email"
              ? base + "/respond?token=" + encodeURIComponent(p.token)
              : "";
          const t = templates(shop.settings)[event.kind];
          const values = {
            verificationUrl: link,
            responseUrl,
            outcome: p.outcome || "",
            reference: "",
          };
          await transport.sendMail({
            from:
              process.env.MAIL_FROM || "WholesaleGate <no-reply@example.test>",
            to: p.email,
            subject: renderTemplate(t.subject, values).replace(/[\r\n]/g, " "),
            text:
              renderTemplate(t.text, values) +
              (responseUrl ? "\nRespond securely: " + responseUrl : ""),
            html: t.html ? renderTemplate(t.html, values, true) : undefined,
            messageId: "<" + event.id + "@wholesalegate.local>",
          });
        } else if (
          event.kind === "expiry-email" ||
          event.kind === "drift-email"
        ) {
          const p = z.object({ email: z.email() }).parse(event.payload);
          await transport.sendMail({
            from:
              process.env.MAIL_FROM || "WholesaleGate <no-reply@example.test>",
            to: p.email,
            subject:
              event.kind === "drift-email"
                ? "Wholesale account review due"
                : "Wholesale evidence review due",
            text:
              event.kind === "drift-email"
                ? "A Shopify company configuration changed. Open WholesaleGate to review the account."
                : "A certificate is approaching expiry. Open WholesaleGate to review the reapproval queue.",
          });
        } else if (event.kind === "test-email") {
          const p = z
            .object({ email: z.email(), template: templateSchema })
            .parse(event.payload);
          const v = {
            verificationUrl: "https://example.test/verify",
            outcome: "Approved",
            reference: "WG-EXAMPLE",
          };
          await transport.sendMail({
            from:
              process.env.MAIL_FROM || "WholesaleGate <no-reply@example.test>",
            to: p.email,
            subject: renderTemplate(p.template.subject, v).replace(
              /[\r\n]/g,
              " ",
            ),
            text: renderTemplate(p.template.text, v),
            html: p.template.html
              ? renderTemplate(p.template.html, v, true)
              : undefined,
          });
        } else throw new Error("Unknown outbox kind");
        await db.outbox.update({
          where: { id: event.id },
          data: { delivered: true, leaseUntil: null, lastError: null },
        });
      } catch {
        const delay =
          Math.min(3600000, 30000 * 2 ** event.attempts) +
          Math.floor(Math.random() * 10000);
        await db.outbox.update({
          where: { id: event.id },
          data: {
            leaseUntil: new Date(Date.now() + delay),
            lastError: "Delivery or job execution failed",
          },
        });
        throw new Error("Outbox job failed");
      }
    }
  },
);
async function scheduleCompanySync() {
  const period = Math.floor(Date.now() / 3600000);
  let cursor: string | undefined;
  do {
    const apps = await db.application.findMany({
      where: {
        status: "Active",
        shop: { installed: true },
        workflow: { remoteId: { not: null } },
      },
      select: { id: true, shopId: true },
      orderBy: { id: "asc" },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (apps.length)
      await db.outbox.createMany({
        data: apps.map((a) => ({
          shopId: a.shopId,
          kind: "company-sync",
          key: "sync:" + a.id + ":" + period,
          payload: { applicationId: a.id },
        })),
        skipDuplicates: true,
      });
    cursor = apps.length === 200 ? apps.at(-1)?.id : undefined;
  } while (cursor);
}
async function relay() {
  await db.commercialChange.updateMany({
    where: {
      state: "Applying",
      updatedAt: { lt: new Date(Date.now() - 15 * 60000) },
    },
    data: {
      state: "Repair required",
      error: "Interrupted change. Inspect Shopify before reconciliation.",
    },
  });
  await db.workflow.updateMany({
    where: {
      state: { in: ["RUNNING", "RECONCILING"] },
      updatedAt: { lt: new Date(Date.now() - 15 * 60000) },
    },
    data: {
      state: "REPAIR_REQUIRED",
      error: "Interrupted workflow; inspect before retrying",
    },
  });

  await publishPending((id) =>
    boss.send(
      queue,
      { id },
      { singletonKey: id, retryLimit: 5, retryDelay: 30, retryBackoff: true },
    ),
  );
}
await checkExpiry();
await enforceRetention();
await scheduleCompanySync();
await relay();
const expiryTimer = setInterval(
  () =>
    void Promise.all([
      checkExpiry(),
      scheduleCompanySync(),
      enforceRetention(),
    ]).catch(() => console.error("Scheduled work failed")),
  3600000,
);
const timer = setInterval(
  () => void relay().catch(() => console.error("Outbox relay failed")),
  5000,
);
async function stop() {
  clearInterval(timer);
  clearInterval(heartbeatTimer);
  clearInterval(expiryTimer);
  await boss.stop({ graceful: true });
  await db.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
