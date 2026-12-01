/**
 * Fonctions partagées par stripe-webhook (événement charge.refunded) et rembourser-commande
 * (bouton « Annuler et rembourser » de l'admin).
 *
 *  - appliquerRemboursement : retrouve la commande du paiement remboursé, enregistre le montant
 *    remboursé (statut « remboursee » si le remboursement est complet, stock remis si la commande
 *    n'était pas expédiée) puis prévient la cliente par e-mail.
 *  - Sans risque d'être appelée plusieurs fois pour le même remboursement (Stripe réessaie,
 *    et le bouton de l'admin comme le webhook l'appellent tous les deux) : un seul e-mail part.
 */
import Stripe from "npm:stripe@17";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const euros = (n: unknown) => Number(n).toFixed(2).replace(".", ",") + " €";
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Id de la commande payée avec ce paiement Stripe (ou null). */
async function trouverCommande(stripe: Stripe, supabase: SupabaseClient, paymentIntent: string) {
  const { data, error } = await supabase
    .from("commandes")
    .select("id")
    .eq("stripe_payment_intent", paymentIntent)
    .maybeSingle();
  if (error) throw error;
  if (data) return data.id as string;

  // Commandes anciennes sans référence de paiement : on passe par la session Stripe
  const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
  const session = sessions.data[0];
  const id = session?.client_reference_id;
  if (!id) return null;
  const { data: c, error: err2 } = await supabase
    .from("commandes")
    .select("id")
    .eq("id", id)
    .eq("stripe_session_id", session.id)
    .maybeSingle();
  if (err2) throw err2;
  return c ? (c.id as string) : null;
}

export type ResultatRemboursement = {
  commande_id: string;
  statut_avant: string;
  stock_remis: boolean;
  email: boolean | null; // true envoyé (ou déjà), null non configuré, false échec
} | null;

/** Enregistre en base le remboursement décrit par ce paiement Stripe (charge), puis prévient la cliente. */
export async function appliquerRemboursement(
  stripe: Stripe,
  supabase: SupabaseClient,
  charge: Stripe.Charge,
): Promise<ResultatRemboursement> {
  const paymentIntent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!paymentIntent) return null;
  const commandeId = await trouverCommande(stripe, supabase, paymentIntent);
  if (!commandeId) {
    console.warn("Remboursement d'un paiement sans commande connue :", paymentIntent);
    return null;
  }

  const { data, error } = await supabase.rpc("enregistrer_remboursement", {
    p_commande: commandeId,
    p_montant: charge.amount_refunded / 100,
    p_complet: charge.refunded === true,
  });
  if (error) throw error;
  if (!data) return null;

  let email: boolean | null;
  try {
    email = await envoyerEmailRemboursement(supabase, commandeId, charge.refunded === true);
  } catch (e) {
    console.error("E-mail de remboursement non envoyé :", e);
    email = false;
  }
  return { ...(data as { commande_id: string; statut_avant: string; stock_remis: boolean }), email };
}

/**
 * Prévient la cliente du montant remboursé depuis le dernier e-mail (un seul envoi par remboursement).
 * Renvoie true si envoyé (ou rien de nouveau à annoncer), null si l'envoi serveur n'est pas configuré.
 */
async function envoyerEmailRemboursement(supabase: SupabaseClient, commandeId: string, complet: boolean) {
  const cle = Deno.env.get("EMAILJS_PRIVATE_KEY");
  if (!cle) return null;

  const { data: c, error } = await supabase
    .from("commandes")
    .select("id, nom_client, email_client, total, rembourse, rembourse_notifie")
    .eq("id", commandeId)
    .single();
  if (error) throw error;
  const deja = Number(c.rembourse_notifie);
  const montant = Math.round((Number(c.rembourse) - deja) * 100) / 100;
  if (montant <= 0) return true;

  // Verrou : seul l'appel qui fait passer rembourse_notifie de « deja » au nouveau total envoie l'e-mail
  const { data: verrou, error: errVerrou } = await supabase
    .from("commandes")
    .update({ rembourse_notifie: c.rembourse })
    .eq("id", commandeId)
    .eq("rembourse_notifie", deja)
    .select("id")
    .maybeSingle();
  if (errVerrou) throw errVerrou;
  if (!verrou) return true; // un autre appel s'en occupe

  try {
    const ref = c.id.slice(0, 8).toUpperCase();
    const emailAtelier = Deno.env.get("EMAIL_ATELIER") ?? "";
    const phrase = complet
      ? `votre commande <strong>${esc(ref)}</strong> a été annulée et intégralement remboursée : <strong>${esc(euros(montant))}</strong>.`
      : `un remboursement de <strong>${esc(euros(montant))}</strong> a été effectué sur votre commande <strong>${esc(ref)}</strong>.`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#24302a;max-width:600px;">
<p>Bonjour ${esc(c.nom_client)},</p>
<p>Je vous confirme que ${phrase}</p>
<p>Le montant sera recrédité sur la carte utilisée pour le paiement, en général sous 5 à 10 jours ouvrés selon votre banque.</p>
<p>Pour toute question, il vous suffit de répondre à cet e-mail.</p>
<p>Belle journée,<br>Histoire et bijoux</p>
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
          to_email: c.email_client,
          reply_to: emailAtelier,
          titre: complet ? `Remboursement de votre commande ${ref}` : `Remboursement partiel de votre commande ${ref}`,
          contenu_html: html,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!rep.ok) throw new Error(`EmailJS a répondu ${rep.status} : ${await rep.text()}`);
    return true;
  } catch (e) {
    // On relâche le verrou pour qu'un nouvel essai de Stripe puisse renvoyer l'e-mail
    await supabase.from("commandes").update({ rembourse_notifie: deja }).eq("id", commandeId).eq("rembourse_notifie", c.rembourse);
    throw e;
  }
}
