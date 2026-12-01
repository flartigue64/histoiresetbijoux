/**
 * notifier-message
 * Prévient l'atelier par e-mail à chaque nouveau message du formulaire de contact.
 *
 * Appelée uniquement par la base (trigger sur messages_contact, via pg_net) avec { id } et
 * l'en-tête x-notification-secret (secret « newsletter_cron » rangé dans Vault, vérifié par
 * la fonction verifier_secret_newsletter). Le message est relu en base : rien de ce que
 * l'appel contient n'est envoyé tel quel.
 *
 * E-mail envoyé par l'API EmailJS avec le modèle de la newsletter (EMAILJS_TEMPLATE_NEWSLETTER,
 * par défaut « template_newsletter » : {{to_email}}, {{titre}}, {{{contenu_html}}}, {{reply_to}}),
 * adressé à EMAIL_ATELIER, avec « Répondre » vers la personne qui a écrit.
 *
 * Déploiement : sans vérification JWT (c'est la base qui appelle, le secret fait foi).
 * Secrets : EMAILJS_PRIVATE_KEY, EMAIL_ATELIER (SITE_URL facultatif, pour le lien vers l'admin)
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const SUJETS: Record<string, string> = {
  question: "Question sur un produit",
  "sur-mesure": "Commande sur-mesure",
  commande: "Suivi de commande",
  autre: "Autre",
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const reponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reponse({ erreur: "Méthode non autorisée" }, 405);

  const secret = req.headers.get("x-notification-secret") ?? "";
  const { data: ok } = await supabase.rpc("verifier_secret_newsletter", { p_secret: secret });
  if (ok !== true) return reponse({ erreur: "Accès refusé" }, 403);

  let id: unknown;
  try {
    ({ id } = await req.json());
  } catch {
    return reponse({ erreur: "Requête invalide" }, 400);
  }
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return reponse({ erreur: "Identifiant invalide" }, 400);

  const cle = Deno.env.get("EMAILJS_PRIVATE_KEY");
  const emailAtelier = Deno.env.get("EMAIL_ATELIER");
  if (!cle || !emailAtelier) return reponse({ erreur: "Envoi des e-mails non configuré" }, 500);

  const { data: m, error } = await supabase
    .from("messages_contact")
    .select("id, created_at, nom, email, sujet, message")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("notifier-message :", error);
    return reponse({ erreur: "Lecture impossible" }, 500);
  }
  if (!m) return reponse({ erreur: "Message introuvable" }, 404);

  const sujet = SUJETS[m.sujet ?? ""] ?? "Message";
  const site = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
  const date = new Date(m.created_at).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#24302a;max-width:600px;">
<p><strong>Nouveau message reçu sur le site</strong> (${esc(sujet)}), le ${esc(date)}.</p>
<p><strong>De :</strong> ${esc(m.nom)} &lt;${esc(m.email)}&gt;</p>
<div style="white-space:pre-wrap;background:#f6f1e7;padding:14px 16px;border-radius:6px;">${esc(m.message)}</div>
<p style="font-size:13px;color:#6b6252;">Pour répondre, utilisez simplement « Répondre » : la réponse part vers ${esc(m.email)}.${
    site ? ` Tous les messages sont aussi dans l'<a href="${esc(site)}/admin.html">espace de gestion</a>.` : ""
  }</p>
</div>`;

  const rep = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: Deno.env.get("EMAILJS_SERVICE_ID") ?? "service_ui36rdd",
      template_id: Deno.env.get("EMAILJS_TEMPLATE_NEWSLETTER") ?? "template_newsletter",
      user_id: Deno.env.get("EMAILJS_PUBLIC_KEY") ?? "zwpdfuigCTIuggkSf",
      accessToken: cle,
      template_params: {
        to_email: emailAtelier,
        reply_to: m.email,
        titre: `Nouveau message de ${String(m.nom).slice(0, 80)} : ${sujet}`,
        contenu_html: html,
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!rep.ok) {
    console.error("notifier-message : EmailJS a répondu", rep.status, await rep.text());
    return reponse({ erreur: "Envoi refusé par EmailJS" }, 502);
  }
  return reponse({ envoye: true });
});
