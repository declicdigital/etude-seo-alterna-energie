import { z } from "zod";
import { editorialLink } from "./editorial-links";
import { EDITORIAL_SPACES } from "./editorial-spaces";
import { escapeHtml } from "./mail-layout";
import { notificationCta, notificationDeadline, notificationRecipients } from "./article-notification";
import { DIGICOM_TEAM_EMAIL, DIGICOM_TEAM_NAME, isPilot } from "./digicom-team";
import { isRewriteArticle, REWRITE_NOTE_HTML, REWRITE_NOTE_TEXT, rewriteSubject } from "./rewrite-mail";

/** @deprecated Destinataire équipe : utiliser DIGICOM_TEAM_EMAIL. */
export const GEOFFREY_EMAIL = DIGICOM_TEAM_EMAIL;
export const stepReminderSchema = z.object({
  articleId: z.string().min(1).max(200),
  stepKey: z.string().min(1).max(120),
  space: z.enum(EDITORIAL_SPACES).optional(),
});
export function canSendStepReminder(isAdmin: boolean, email: string | null | undefined) {
  return isPilot(isAdmin, email);
}
const stepSchema = z.object({ key: z.string(), assignee: z.string().optional(), status: z.string().optional(), deadline: z.string().optional() });
export const reminderArticleSchema = z.object({
  title: z.string(), audience: z.string().optional(), type: z.string().optional(),
  subject: z.string().optional(), deadline: z.string().optional(), docxLink: z.string().optional(),
  steps: z.array(stepSchema),
});
export const reminderConfigSchema = z.array(z.object({
  key: z.string(), label: z.string(), assignee: z.string().optional(),
  emails: z.record(z.string(), z.string()).optional(),
}));
const defaults: Record<string, Record<string, string>> = {
  redaction: { Aurorae: "caroline@aurorae-editorial.com, elodie@aurorae-editorial.com", Marina: "contact@marinatravert.com" },
  integration: { Marick: "marick.navarro.ext@soregies.fr", Matthieu: DIGICOM_TEAM_EMAIL, Geoffrey: DIGICOM_TEAM_EMAIL },
  brief: { Matthieu: DIGICOM_TEAM_EMAIL, Geoffrey: DIGICOM_TEAM_EMAIL },
};
export function buildStepReminder(
  input: z.infer<typeof stepReminderSchema>,
  article: z.infer<typeof reminderArticleSchema>,
  config: z.infer<typeof reminderConfigSchema>,
  users: { email: string; full_name: string | null }[] = [],
) {
  const review = ["validation", "relecture"].includes(input.stepKey);
  const pro = !input.space && article.audience === "Professionnel";
  const planete = input.space === "planete";
  if ((input.space === "strategie" && article.type === "Réécriture" && (review || input.stepKey === "image")) || (!pro && input.stepKey === "expert") || input.stepKey === "validation" || (planete && !["redaction", "integration"].includes(input.stepKey))) {
    throw new Error("Cette étape n’existe pas pour cet article.");
  }
  const step = article.steps.find(s => s.key === input.stepKey);
  const cfg = config.find(c => c.key === input.stepKey);
  if (!step || !cfg) throw new Error("Cette étape n’existe plus. Rechargez la page.");
  const assignee = step.assignee?.trim() || cfg.assignee?.trim() || (input.stepKey === "brief" || (planete && input.stepKey === "integration") ? DIGICOM_TEAM_NAME : "");
  // « Autre » n'est qu'une étiquette : elle ne désigne personne de précis, donc aucun rappel ne peut partir.
  if (assignee === "Autre") throw new Error("« Autre » ne désigne personne de précis : choisis un rédacteur nommé pour envoyer un rappel.");
  const raw = (["geoffrey", "matthieu"].includes(assignee.toLowerCase()) && (input.stepKey === "brief" || input.stepKey === "image" || (planete && input.stepKey === "integration")) ? DIGICOM_TEAM_EMAIL : "") || cfg.emails?.[assignee] || defaults[input.stepKey]?.[assignee] || "";
  const configured = raw.split(/[,;\s]+/).filter(Boolean);
  const matched = users.filter(u => u.full_name?.trim().toLowerCase() === assignee.toLowerCase()).map(u => u.email);
  const kind = input.stepKey === "image" ? "image" : review ? "relecture" : undefined;
  const recipients = notificationRecipients(kind, configured.length ? configured : matched);
  if (!recipients.length || recipients.some(email => !z.string().email().safeParse(email).success)) {
    throw new Error("Renseignez l’adresse mail de ce responsable dans les réglages du pipeline.");
  }
  const label = pro && input.stepKey === "redaction" ? "Édition" : cfg.label;
  const message = input.stepKey === "image"
    ? "Rappel : cet article a été rédigé. Merci de lui trouver une image, de l’ajouter dans la carte et de valider l’étape Image."
    : review ? "Rappel : cet article a été rédigé et son image a été ajoutée. Merci de le relire et de valider l’étape Relecture dans la carte."
    : input.stepKey === "redaction" ? "Rappel : cet article attend sa rédaction. Merci de compléter le document et de valider l’étape Édition dans la carte."
    : input.stepKey === "expert" ? "Rappel : cet article a été rédigé et attend votre relecture métier. Merci de le relire et de valider cette étape dans la carte."
    : input.stepKey === "integration" ? "Rappel : cet article attend son intégration dans le site. Merci de l’intégrer, de renseigner le lien publié et de valider cette étape dans la carte."
    : input.stepKey === "brief" ? "Rappel : le brief de cet article reste à compléter. Merci de compléter les informations et de valider cette étape dans la carte."
    : `Rappel : cet article attend votre intervention à l’étape « ${label} ». Merci de compléter et de valider cette étape dans la carte.`;
  const b = (t: string) => `<strong>${escapeHtml(t)}</strong>`;
  const rewrite = isRewriteArticle(article.type);
  const introHtml = `Bonjour,<br><br>` + (input.stepKey === "image"
    ? `${b("Rappel")} : cet article a été rédigé. Merci de ${b("trouver une image")}, de l’${b("ajouter")} dans la carte et de valider l’étape ${b("Image")}.`
    : review ? `${b("Rappel")} : cet article a été rédigé et son image a été ajoutée. Merci de ${b("relire l’article")} et de valider l’étape ${b("Relecture")} dans la carte.`
    : input.stepKey === "redaction" ? `${b("Rappel")} : cet article attend sa ${b("rédaction")}. Merci de compléter le document et de valider l’étape ${b(label)} dans la carte.`
    : input.stepKey === "expert" ? `${b("Rappel")} : cet article a été rédigé et attend votre ${b("relecture métier")}. Merci de le relire et de valider cette étape dans la carte.`
    : input.stepKey === "integration" ? `${b("Rappel")} : cet article attend son ${b("intégration dans le site")}. Merci de l’intégrer, de renseigner le ${b("lien publié")} et de valider cette étape dans la carte.`
    : input.stepKey === "brief" ? `${b("Rappel")} : le ${b("brief")} de cet article reste à compléter. Merci de compléter les informations et de valider cette étape dans la carte.`
    : `${b("Rappel")} : cet article attend votre intervention à l’étape « ${b(label)} ». Merci de compléter et de valider cette étape dans la carte.`)
    + (rewrite ? REWRITE_NOTE_HTML : "");
  return {
    recipients, label, message: rewrite ? `${message} ${REWRITE_NOTE_TEXT}` : message, introHtml,
    subject: rewriteSubject(`Rappel · ${label} : « ${article.title} »`, article.type),
    cta: notificationCta(kind),
    url: editorialLink(input.articleId, input.stepKey, kind === "image" ? "images" : undefined, false, input.space, article.title),
    deadline: notificationDeadline(step.deadline || (input.stepKey === "integration" ? undefined : article.deadline), kind, recipients),
  };
}