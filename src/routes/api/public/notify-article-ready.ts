import { createFileRoute } from "@tanstack/react-router";
import { signHtml, signText } from "@/lib/mail-signature";
import { z } from "zod";
import { notificationLink } from "@/lib/editorial-links";
import { notificationCta, notificationDeadline, notificationRecipients, savedIntegrationDeadline, SERVICE_COMMUNICATION_EMAILS } from "@/lib/article-notification";
import { MAIL_SENDER } from "@/lib/mail-sender";
import { frDate } from "@/lib/step-deadlines";
import { editorialMailHtml } from "@/lib/mail-layout";
import { EDITORIAL_SPACES, spaceLabel, spacePrefix } from "@/lib/editorial-spaces";
import { brevoRecipients, DIGICOM_TEAM_EMAIL, DIGICOM_TEAM_NAME } from "@/lib/digicom-team";
import { isRewriteArticle, REWRITE_NOTE_HTML, REWRITE_NOTE_TEXT, rewriteSubject } from "@/lib/rewrite-mail";
const BodySchema = z.object({
  space: z.enum(EDITORIAL_SPACES).optional(),
  type: z.enum(["Réécriture", "Création"]).optional(),
  articleId: z.string().max(200).optional(),
  stepKey: z.string().max(120).optional(),
  kind: z.enum(["ready", "image", "relecture", "integration", "published"]).optional(),
  to: z.array(z.string().email()).max(10).optional(),
  sujet: z.string().max(300).optional().default(""),
  h1: z.string().max(300).optional().default(""),
  editrice: z.string().max(120).optional().default(""),
  cible: z.string().max(60).optional(),
  categorie: z.string().max(120).optional(),
  energie: z.string().max(120).optional(),
  deadline: z.string().max(40).optional(),
  /** Deadline de l'étape suivante (automatique ou posée par Geoffrey), affichée dans le mail. */
  stepDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  docx: z.string().max(1000).optional(),
  /** Réécriture : l'étape Image a été validée en gardant l'image existante (lu dans l'article enregistré). */
  existingImage: z.boolean().optional(),
});

const GATEWAY_URL = "https://connector-gateway.lovable.dev/brevo";
const SENDER = MAIL_SENDER;
const ADMIN_EMAIL = DIGICOM_TEAM_EMAIL;
const CC_EMAIL = DIGICOM_TEAM_EMAIL;
const RELECTURE_EMAILS: readonly string[] = SERVICE_COMMUNICATION_EMAILS;
const INTEGRATION_EMAIL = "marick.navarro.ext@soregies.fr";

function buildHtml(p: z.infer<typeof BodySchema>): string {
  const introHtml = p.kind === "image"
  ? `Bonjour ${DIGICOM_TEAM_NAME},<br><br>L'article a été rédigé${p.cible === 'Professionnel' && !p.space ? ' et relu par l’expert métier' : ''}. Merci de <strong>trouver une image</strong>, de l'<strong>ajouter</strong> dans la carte et de valider l'étape <strong>Image</strong>.`
  : p.kind === "relecture"
  ? `Bonjour,<br><br>${p.existingImage ? "L'article a été réécrit et garde son image actuelle (aucune nouvelle image)." : "L'article a été rédigé et son image a été ajoutée."} Merci de <strong>relire l'article</strong> et de valider l'étape <strong>Relecture</strong>.`
  : p.kind === "integration"
   ? (p.space === "planete"
     ? `Bonjour ${DIGICOM_TEAM_NAME},<br><br>L'article ci-dessous a été <strong>rédigé</strong>. Il est prêt à être <strong>intégré dans le site</strong>.`
     : p.space === "strategie" && p.type === "Réécriture"
     ? `Bonjour,<br><br>La <strong>réécriture est terminée</strong>. L'article ci-dessous est prêt à être <strong>intégré dans le site</strong>.`
     : `Bonjour,<br><br>L'article ci-dessous est prêt : la <strong>relecture est faite</strong> et ${p.existingImage ? "<strong>l'image actuelle de l'article est conservée</strong> (réécriture, aucune nouvelle image)" : "<strong>l'image est validée</strong> (visible dans la carte de l'article)"}. Il ne vous reste plus qu'à <strong>l'intégrer dans le site</strong>.`)
  : p.kind === "published"
  ? `Bonjour ${DIGICOM_TEAM_NAME},<br><br>L'article ci-dessous a été <strong>intégré dans le site</strong> : toutes les étapes sont terminées et il a été ajouté au blog.`
  : `Un nouvel article est <strong>prêt à être rédigé</strong> : la ligne « À rédiger » a été enregistrée et l'article a été créé dans le suivi.`;
  const due = p.stepDeadline && p.kind !== "published" ? frDate(p.stepDeadline) : "";
  const intro = isRewriteArticle(p.type) && p.kind !== "published" ? introHtml + REWRITE_NOTE_HTML : introHtml;
  return editorialMailHtml({
    heading: `Digicom · ${spaceLabel(p.space)}`,
    introHtml: due ? `${intro}<br><br>Deadline : <strong>à valider au plus tard le ${due}</strong>.` : intro,
    fields: [
      ["Type", p.type],
      ["Sujet", p.sujet],
      ["Nom de l'article (H1)", p.h1],
      ["Édition", p.editrice],
      ["Cible", p.cible],
      ["Catégorie", p.categorie],
      ["Énergie", p.energie],
      ["Deadline", p.deadline],
      ["Lien du doc", p.docx],
    ],
    cta: { label: notificationCta(p.kind), url: notificationLink(p.kind, p.articleId, p.stepKey, p.space, p.h1) },
  });
}

export const Route = createFileRoute("/api/public/notify-article-ready")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
        if(!token) return Response.json({error:'unauthorized'}, {status:401});
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        const {data: {user}, error: authError} = await supabaseAdmin.auth.getUser(token);
        if(authError || !user) return Response.json({error:'unauthorized'}, {status:401});
        const {data: profile} = await supabaseAdmin.from('profiles').select('status').eq('id',user.id).maybeSingle();
        if(profile?.status !== 'approved') return Response.json({error:'forbidden'}, {status:403});
        let payload: z.infer<typeof BodySchema>;
        try {
          payload = BodySchema.parse(await request.json());
        } catch {
          return Response.json({ error: "invalid_body" }, { status: 400 });
        }

        // Mail content always comes from the saved article, never from the caller's payload.
        if (!payload.articleId) return Response.json({ error: "article_required" }, { status: 400 });
        {
          const { data: saved, error: readError } = await supabaseAdmin.from("editorial_kv").select("value")
            .eq("key", `${spacePrefix(payload.space)}article:${payload.articleId}`).maybeSingle();
          if (readError || !saved) return Response.json({ error: "article_unavailable" }, { status: 409 });
          try {
            const a = JSON.parse(saved.value) as Record<string, unknown> & { steps?: { key: string; assignee?: string; deadline?: string; status?: string; existingImage?: unknown }[] };
            const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
            const red = a.steps?.find((st) => st.key === "redaction");
            const nextStep = a.steps?.find((st) => st.key === payload.stepKey);
            const nd = nextStep?.deadline && /^\d{4}-\d{2}-\d{2}$/.test(nextStep.deadline) ? nextStep.deadline : undefined;
            payload = {
              ...payload,
              type: a["type"] === "Réécriture" || a["type"] === "Création" ? (a["type"] as "Réécriture" | "Création") : undefined,
              sujet: str(a["subject"], 300), h1: str(a["title"], 300), editrice: str(red?.assignee, 120),
              cible: str(a["audience"], 60), categorie: str(a["category"], 120), energie: str(a["energy"], 120),
              deadline: str(a["deadline"], 40), docx: str(a["docxLink"], 1000),
              existingImage: a.steps?.some((st) => st.key === "image" && st.status === "done" && !!st.existingImage) ?? false,
              stepDeadline: payload.kind === "integration" ? savedIntegrationDeadline(saved.value) : nd,
            };
            if (payload.kind === "integration") payload = { ...payload, deadline: undefined };
          } catch { return Response.json({ error: "article_unavailable" }, { status: 409 }); }
        }

        const lovableKey = process.env["LOVABLE_API_KEY"];
        const brevoKey = process.env["BREVO_API_KEY"];
        if (!lovableKey || !brevoKey) {
          console.error("mail secrets missing");
          return Response.json({ error: "mail_not_configured" }, { status: 500 });
        }

        const appUrl = notificationLink(payload.kind, payload.articleId, payload.stepKey, payload.space, payload.h1);
        const isImage = payload.kind === "image";
        const isRel = payload.kind === "relecture";
        const isInt = payload.kind === "integration";
        const isPub = payload.kind === "published";
        // Parlons Planète: the Digicom team integrates the articles himself.
        const defaultTo: readonly string[] = isRel ? RELECTURE_EMAILS : isInt && payload.space !== "planete" ? [INTEGRATION_EMAIL] : [ADMIN_EMAIL];
        // Custom recipients are only allowed if they're configured in the pipeline settings.
        let allowedTo: string[] = [];
        if (!isPub && !isImage && !isRel && payload.to && payload.to.length) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: cfgRow } = await supabaseAdmin.from("editorial_kv").select("value").eq("key", `${spacePrefix(payload.space)}pipeline-config`).maybeSingle();
          const known = new Set<string>();
          try {
            const cfg = cfgRow?.value ? (JSON.parse(cfgRow.value) as { emails?: Record<string, string> }[]) : [];
            for (const c of cfg) for (const raw of Object.values(c.emails ?? {}))
              String(raw).split(/[,;\s]+/).forEach((m) => m.trim() && known.add(m.trim().toLowerCase()));
          } catch { /* ignore */ }
          // Only addresses of approved Digicom accounts may receive these notifications.
          const { data: approvedRows } = await supabaseAdmin.from("profiles").select("email").eq("status", "approved");
          const approved = new Set((approvedRows ?? []).map((r) => String(r.email).toLowerCase()));
          allowedTo = [...new Set(payload.to.filter((m) => known.has(m.toLowerCase()) && approved.has(m.toLowerCase())))];
        }
        const recipients = notificationRecipients(payload.kind, allowedTo.length ? allowedTo : defaultTo);
        payload = { ...payload, deadline: notificationDeadline(payload.deadline, payload.kind, recipients) };
        const subject = rewriteSubject(isImage ? `Image à ajouter : « ${payload.h1} »` : isRel
          ? `Relecture à faire : « ${payload.h1} »`
          : isInt
          ? `À intégrer dans le site : « ${payload.h1} »`
          : isPub
          ? `Article intégré et publié : « ${payload.h1} »`
          : `Article prêt à rédiger : « ${payload.h1} »`, isPub ? undefined : payload.type);
        const text = isPub ? [
          `Bonjour ${DIGICOM_TEAM_NAME},`,
          "",
          "L'article ci-dessous a été intégré dans le site : toutes les étapes sont terminées et il a été ajouté au blog.",
          "",
          `Nom de l'article (H1) : ${payload.h1}`,
          `Sujet : ${payload.sujet}`,
          "",
          `Ouvrir Digicom : ${appUrl}`,
        ].join("\r\n") : isImage ? [
          `Bonjour ${DIGICOM_TEAM_NAME},`, "",
          "L'article a été rédigé. Merci de trouver une image, de l'ajouter dans la carte et de valider l'étape Image.",
          `Nom de l'article (H1) : ${payload.h1}`, `Sujet : ${payload.sujet}`,
          payload.docx ? `Lien du doc : ${payload.docx}` : null,
          `${notificationCta("image")} : ${appUrl}`,
        ].filter((l): l is string => l !== null).join("\r\n") : isRel ? [
          "Bonjour,",
          "",
          payload.existingImage ? "L'article a été réécrit et garde son image actuelle (aucune nouvelle image)." : "L'article a été rédigé et son image a été ajoutée.",
          "Merci de relire l'article et de valider l'étape Relecture dans la carte.",
          "",
          `Nom de l'article (H1) : ${payload.h1}`,
          `Sujet : ${payload.sujet}`,
          payload.docx ? `Lien du doc : ${payload.docx}` : null,
          "",
          `${notificationCta("relecture")} : ${appUrl}`,
        ].filter((l): l is string => l !== null).join("\r\n") : isInt ? [
          "Bonjour,",
          "",
          payload.space === "planete" ? "L'article ci-dessous a été rédigé. Il est prêt à être intégré dans le site." : payload.space === "strategie" && payload.type === "Réécriture" ? "La réécriture est terminée. L'article ci-dessous est prêt à être intégré dans le site." : payload.existingImage ? "L'article ci-dessous est prêt : la relecture est faite et l'image actuelle de l'article est conservée (réécriture, aucune nouvelle image)." : "L'article ci-dessous est prêt : la relecture est faite et l'image est validée (visible dans la carte de l'article).",
          "Il ne vous reste plus qu'à l'intégrer dans le site.",
          "",
          `Nom de l'article (H1) : ${payload.h1}`,
          `Sujet : ${payload.sujet}`,
          payload.docx ? `Lien du doc : ${payload.docx}` : null,
          "",
          `Ouvrir Digicom : ${appUrl}`,
        ].filter((l): l is string => l !== null).join("\r\n") : [
          `Bonjour ${DIGICOM_TEAM_NAME},`,
          "",
          "Un nouvel article est prêt à être rédigé (ligne « À rédiger » enregistrée) :",
          "",
          `Sujet : ${payload.sujet}`,
          `Nom de l'article (H1) : ${payload.h1}`,
          `Édition : ${payload.editrice}`,
          payload.cible ? `Cible : ${payload.cible}` : null,
          payload.categorie ? `Catégorie : ${payload.categorie}` : null,
          payload.energie ? `Énergie : ${payload.energie}` : null,
          payload.deadline ? `Deadline : ${payload.deadline}` : null,
          payload.docx ? `Lien du doc : ${payload.docx}` : null,
          "",
          `Ouvrir Digicom : ${appUrl}`,
        ]
          .filter((l): l is string => l !== null)
          .join("\r\n");

        const stepDue = payload.stepDeadline && !isPub ? frDate(payload.stepDeadline) : "";
        // La deadline se lit juste avant les informations de l'article.
        const textWithDeadline = stepDue
          ? text.replace(/\r\n(?=Nom de l'article \(H1\)|Sujet :)/, `\r\nDeadline : à valider au plus tard le ${stepDue}.\r\n\r\n`)
          : text;
        // Réécriture : la consigne d'attention se lit juste après « Bonjour ».
        const textContent = isRewriteArticle(payload.type) && !isPub
          ? textWithDeadline.replace("\r\n\r\n", `\r\n\r\n${REWRITE_NOTE_TEXT}\r\n\r\n`)
          : textWithDeadline;
        const subjectWithDeadline = stepDue ? `${subject} · avant le ${stepDue}` : subject;
        const res = await fetch(`${GATEWAY_URL}/smtp/email`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${lovableKey}`,
            "X-Connection-Api-Key": brevoKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sender: SENDER,
            ...brevoRecipients(recipients, [CC_EMAIL]),
            subject: subjectWithDeadline,
            textContent: signText(textContent),
            htmlContent: signHtml(buildHtml(payload)),
          }),
        });
        if (!res.ok) {
          const errorBody = await res.text();
          console.error(`Brevo send failed [${res.status}]: ${errorBody}`);
          return Response.json({ error: "send_failed", status: res.status }, { status: 502 });
        }
        return Response.json({ sent: 1 });
      },
    },
  },
});
