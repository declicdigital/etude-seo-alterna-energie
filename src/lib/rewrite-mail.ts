/**
 * Articles en réécriture (type « Réécriture » choisi sur la carte, ou posé par « Garder l'image existante »).
 * Demande de l'équipe Digicom : les mails doivent dire clairement qu'il s'agit d'une réécriture d'un article
 * déjà en ligne, car le degré d'attention n'est pas le même que pour une création.
 */
export const isRewriteArticle = (type: unknown): boolean => type === "Réécriture";

export const REWRITE_NOTE_TEXT =
  "À noter : c'est une réécriture d'un article déjà en ligne, pas une création. Le degré d'attention n'est pas le même.";

export const REWRITE_NOTE_HTML =
  `<br><br><span style="display:inline-block;background:#fef3c7;color:#92400e;border-radius:6px;padding:8px 12px">` +
  `✏️ <strong>Réécriture</strong> : c'est la mise à jour d'un article déjà en ligne, pas une création. ` +
  `Le degré d'attention n'est pas le même.</span>`;

export function rewriteSubject(subject: string, type: unknown): string {
  return isRewriteArticle(type) ? `[Réécriture] ${subject}` : subject;
}
