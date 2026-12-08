import { describe, expect, it } from "vitest";
import { isRewriteArticle, rewriteSubject } from "./rewrite-mail";
import { buildStepReminder } from "./step-reminders";

describe("rewrite mails", () => {
  it("prefixes the subject only for rewrites", () => {
    expect(rewriteSubject("Relecture à faire : « A »", "Réécriture")).toBe("[Réécriture] Relecture à faire : « A »");
    expect(rewriteSubject("Relecture à faire : « A »", "Création")).toBe("Relecture à faire : « A »");
    expect(isRewriteArticle(undefined)).toBe(false);
  });
  it("flags blog rewrites in step reminders", () => {
    const article = { title: "Titre", type: "Réécriture", steps: [{ key: "relecture", assignee: "Service Communication" }] };
    const config = [{ key: "relecture", label: "Relecture", assignee: "Service Communication", emails: { "Service Communication": "a@b.fr" } }];
    const r = buildStepReminder({ articleId: "x", stepKey: "relecture" }, article, config);
    expect(r.subject.startsWith("[Réécriture] ")).toBe(true);
    expect(r.introHtml).toContain("Réécriture");
    expect(r.message).toContain("réécriture");
    const plain = buildStepReminder({ articleId: "x", stepKey: "relecture" }, { ...article, type: undefined }, config);
    expect(plain.subject.startsWith("Rappel")).toBe(true);
    expect(plain.introHtml).not.toContain("Réécriture");
  });
});
