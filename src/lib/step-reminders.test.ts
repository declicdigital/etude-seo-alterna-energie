import { describe, expect, it } from "vitest";
import { buildStepReminder, canSendStepReminder } from "./step-reminders";
const GEOFFREY_EMAIL = "geoffrey.delabarre@alterna-energie.fr";
const MATTHIEU_EMAIL = "matthieu.roux@alterna-energie.fr";

const config: Parameters<typeof buildStepReminder>[2] = [
  { key: "image", label: "Image", assignee: "Geoffrey" },
  { key: "redaction", label: "Rédaction" }, { key: "expert", label: "Relecture métier", emails: { Clément: "clement@example.org" } },
  { key: "relecture", label: "Relecture", emails: { "Service Communication": "fannie.laurendin@soregies.fr" } },
  { key: "integration", label: "Intégration", assignee: "Marick" }, { key: "brief", label: "Brief" },
];
const article = { title: "Article réel", deadline: "2026-10-23", audience: "Professionnel", type: "Création", steps: [
  { key: "image", assignee: "Geoffrey" },
  { key: "redaction", assignee: "Aurorae" }, { key: "expert", assignee: "Clément" },
  { key: "relecture", assignee: "Service Communication" }, { key: "integration", assignee: "Marick" }, { key: "brief" },
] };
describe("manual reminders", () => {
  it("allows Geoffrey only when his verified account is admin", () => {
    expect(canSendStepReminder(true, GEOFFREY_EMAIL)).toBe(true);
    expect(canSendStepReminder(false, GEOFFREY_EMAIL)).toBe(false);
    expect(canSendStepReminder(true, MATTHIEU_EMAIL)).toBe(false);
    expect(canSendStepReminder(true, MATTHIEU_EMAIL.toUpperCase())).toBe(false);
    expect(canSendStepReminder(false, MATTHIEU_EMAIL)).toBe(false);
    expect(canSendStepReminder(true, "fannie.laurendin@soregies.fr")).toBe(false);
    expect(canSendStepReminder(true, undefined)).toBe(false);
  });
  it("sends PAC review reminders to Fannie and Coraline together without a deadline", () => {
    const mail = buildStepReminder({ articleId: "test", stepKey: "relecture", space: "strategie" }, article, config);
    expect(mail.recipients).toEqual(["fannie.laurendin@soregies.fr", "coraline.prono@soregies.fr"]);
    expect(mail.deadline).toBeUndefined();
    expect(mail.url).toContain("step=relecture");
  });
  it("does not allow a review reminder for a PAC rewrite", () => {
    expect(() => buildStepReminder({ articleId: "test", stepKey: "relecture", space: "strategie" }, { ...article, type: "Réécriture" }, config)).toThrow();
  });
  it("resolves both Aurorae recipients for edition", () => {
    expect(buildStepReminder({ articleId: "test", stepKey: "redaction" }, article, config).recipients).toEqual(["caroline@aurorae-editorial.com", "elodie@aurorae-editorial.com"]);
  });
  it("refuses a reminder for the « Autre » label", () => {
    expect(() => buildStepReminder({ articleId: "test", stepKey: "redaction" }, { ...article, steps: [{ key: "redaction", assignee: "Autre" }] }, config)).toThrow("ne désigne personne de précis");
  });
  it("sends the expert reminder to the individually assigned expert", () => {
    const mail = buildStepReminder({ articleId: "test", stepKey: "expert" }, article, config);
    expect(mail.recipients).toEqual(["clement@example.org"]);
    expect(mail.url).toContain("step=expert");
  });
  it("sends the integration reminder to Marick without changing the article", () => {
    const before = JSON.stringify(article);
    expect(buildStepReminder({ articleId: "test", stepKey: "integration" }, article, config).recipients).toEqual(["marick.navarro.ext@soregies.fr"]);
    expect(JSON.stringify(article)).toBe(before);
  });
  it("does not substitute a different responsible person when their email is missing", () => {
    expect(() => buildStepReminder({ articleId: "test", stepKey: "redaction" }, { ...article, steps: [{ key: "redaction", assignee: "Unconfigured" }] }, config)).toThrow();
  });
  it("routes brief reminders to Geoffrey", () => {
    expect(buildStepReminder({ articleId: "test", stepKey: "brief", space: "strategie" }, article, config).recipients).toEqual([GEOFFREY_EMAIL]);
  });
  it("routes a saved Matthieu brief to Geoffrey despite legacy configuration", () => {
    const saved = { ...article, steps: [{ key: "brief", assignee: "Matthieu" }] };
    const legacy = [{ key: "brief", label: "Brief", assignee: "Matthieu", emails: { Matthieu: MATTHIEU_EMAIL } }];
    expect(buildStepReminder({ articleId: "test", stepKey: "brief", space: "strategie" }, saved, legacy).recipients).toEqual([GEOFFREY_EMAIL]);
  });
});
it('routes Image reminders (legacy « Geoffrey » assignee) only to Geoffrey with the image destination', () => {
  const mail = buildStepReminder({articleId:'test',stepKey:'image'},article,config);
  expect(mail.recipients).toEqual([GEOFFREY_EMAIL]);
  expect(mail.url).toContain('step=image&focus=images');
});
it('rejects Image reminders on PAC rewrites', () => {
  expect(() => buildStepReminder({articleId:'test',stepKey:'image',space:'strategie'},{...article,type:'Réécriture'},config)).toThrow();
});

describe("mise en forme des rappels", () => {
  it("utilise la même mise en page que les mails d'étape", async () => {
    const { editorialMailHtml } = await import("./mail-layout");
    const { buildStepReminder } = await import("./step-reminders");
    const reminder = buildStepReminder(
      { articleId: "a1", stepKey: "image" },
      { title: "Titre <test>", steps: [{ key: "image", assignee: "Geoffrey" }] },
      [{ key: "image", label: "Image", assignee: "Geoffrey", emails: { Geoffrey: "geoffrey.delabarre@alterna-energie.fr" } }],
    );
    expect(reminder.introHtml).toContain("<strong>trouver une image</strong>");
    const html = editorialMailHtml({
      heading: "Digicom · Blog",
      introHtml: reminder.introHtml,
      fields: [["Nom de l'article (H1)", "Titre <test>"], ["Sujet", undefined]],
      cta: { label: reminder.cta, url: reminder.url },
    });
    expect(html).toContain("background:#047857");
    expect(html).toContain("Titre &lt;test&gt;");
    expect(html).not.toContain("SUJET");
    expect(html).toContain("Notification automatique de Digicom");
  });
});

it('uses the saved integration deadline for Marick rather than the writing deadline', () => {
  const saved = {...article,steps:article.steps.map(s => s.key === 'integration' ? {...s,deadline:'2026-11-30'} : s)};
  expect(buildStepReminder({articleId:'test',stepKey:'integration'},saved,config).deadline).toBe('2026-11-30');
});
it('does not substitute a writing deadline when Marick integration has no deadline', () => {
  expect(buildStepReminder({articleId:'test',stepKey:'integration'},article,config).deadline).toBeUndefined();
});
