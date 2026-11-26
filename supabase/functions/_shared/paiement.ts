/**
 * Fonctions partagées par stripe-webhook et verifier-paiement.
 *
 *  - enregistrerPaiement : passe la commande à « payée » et y recopie ce que la cliente a
 *    choisi sur la page Stripe (mode de livraison, frais, remise d'un code promo, total réel).
 *  - envoyerEmailsCommande : envoie les e-mails de confirmation DEPUIS LE SERVEUR (API EmailJS),
 *    une seule fois par commande. Actif seulement si le secret EMAILJS_PRIVATE_KEY est défini ;
 *    sinon renvoie null et le site garde l'ancien envoi depuis le navigateur.
 */
import Stripe from "npm:stripe@17";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const STATUTS_REPRENABLES = ["en_attente", "expiree", "annulee"]; // jamais revenir de préparée/expédiée à payée
const STATUTS_PAYES = ["payee", "preparee", "expediee"];

/** Récupère la session avec le tarif de livraison choisi (son nom). */
export async function lireSession(stripe: Stripe, sessionId: string) {
  return await stripe.checkout.sessions.retrieve(sessionId, { expand: ["shipping_cost.shipping_rate"] });
}

/**
 * Vérifie la session contre la commande et la marque payée.
 * Renvoie l'id de la commande si le paiement est valide, sinon null.
 */
export async function enregistrerPaiement(supabase: SupabaseClient, session: Stripe.Checkout.Session) {
  const commandeId = session.client_reference_id;
  if (session.payment_status !== "paid" || !commandeId || session.metadata?.commande_id !== commandeId) return null;

  const { data: commande, error } = await supabase
    .from("commandes")
    .select("id, sous_total, stripe_session_id")
    .eq("id", commandeId)
    .maybeSingle();
  if (error) throw error;
  if (!commande || commande.stripe_session_id !== session.id) return null;
  // Le sous-total des articles (avant livraison et remise) doit être celui calculé par le serveur
  if (Math.round(Number(commande.sous_total) * 100) !== session.amount_subtotal) {
    console.error("Sous-total incohérent pour la commande", commandeId);
    return null;
  }

  const tarif = session.shipping_cost?.shipping_rate;
  const modeLivraison = tarif && typeof tarif === "object" ? String(tarif.display_name || "").slice(0, 100) : null;

  const { error: errMaj } = await supabase
    .from("commandes")
    .update({
      statut: "payee",
      paye_le: new Date().toISOString(),
      stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null,
      livraison: (session.shipping_cost?.amount_total ?? 0) / 100,
      remise: (session.total_details?.amount_discount ?? 0) / 100,
      total: (session.amount_total ?? 0) / 100,
      mode_livraison: modeLivraison,
    })
    .eq("id", commandeId)
    .eq("stripe_session_id", session.id)
    .in("statut", STATUTS_REPRENABLES);
  if (errMaj) throw errMaj;
  return commandeId;
}

/** Textes qui changent selon le destinataire : un seul modèle EmailJS suffit ({{titre}}, {{intro}}) */
function textesEmail(destinataire: "atelier" | "client", id: string, nom: string) {
  const ref = id.slice(0, 8).toUpperCase();
  return destinataire === "client"
    ? {
      destinataire,
      titre: `Votre commande Histoire et bijoux ${ref} est confirmée`,
      intro: `Bonjour ${nom}, merci pour votre commande ! Votre paiement a bien été reçu. Je prépare vos pièces avec soin et je vous préviens dès l'expédition.`,
    }
    : {
      destinataire,
      titre: `Nouvelle commande ${ref} de ${nom}`,
      intro: `Nouvelle commande payée par ${nom}.`,
    };
}

const euros = (n: unknown) => Number(n).toFixed(2).replace(".", ",") + " €";

async function envoyerEmailJS(params: Record<string, string>) {
  const rep = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: Deno.env.get("EMAILJS_SERVICE_ID") ?? "service_ui36rdd",
      template_id: params.template_id,
      user_id: Deno.env.get("EMAILJS_PUBLIC_KEY") ?? "zwpdfuigCTIuggkSf",
      accessToken: Deno.env.get("EMAILJS_PRIVATE_KEY"),
      template_params: params,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!rep.ok) throw new Error(`EmailJS a répondu ${rep.status} : ${await rep.text()}`);
}

/**
 * true  = e-mails envoyés (maintenant ou déjà auparavant)
 * null  = envoi serveur non configuré (pas de secret EMAILJS_PRIVATE_KEY)
 * lève une erreur si l'envoi a échoué (le verrou est relâché pour réessayer)
 */
export async function envoyerEmailsCommande(supabase: SupabaseClient, commandeId: string): Promise<true | null> {
  if (!Deno.env.get("EMAILJS_PRIVATE_KEY")) return null;

  // Verrou atomique : un seul appel (webhook ou retour sur le site) envoie les e-mails
  const { data: c, error } = await supabase
    .from("commandes")
    .update({ email_envoye: true })
    .eq("id", commandeId)
    .eq("email_envoye", false)
    .in("statut", STATUTS_PAYES)
    .select("id, nom_client, email_client, adresse, sous_total, livraison, remise, total, mode_livraison")
    .maybeSingle();
  if (error) throw error;
  if (!c) return true; // déjà envoyés

  try {
    const { data: lignes, error: errLignes } = await supabase
      .from("commande_lignes")
      .select("nom_produit, quantite, prix_unitaire")
      .eq("commande_id", commandeId);
    if (errLignes) throw errLignes;

    const articles = (lignes ?? [])
      .map((l) => `- ${l.nom_produit} × ${l.quantite} (${euros(l.prix_unitaire)} l'unité) = ${euros(Number(l.prix_unitaire) * l.quantite)}`)
      .join("\n");
    const params = {
      commande_id: c.id,
      nom: c.nom_client,
      email_client: c.email_client,
      adresse: c.adresse,
      articles,
      sous_total: euros(c.sous_total),
      livraison: `${euros(c.livraison)}${c.mode_livraison ? ` (${c.mode_livraison})` : ""}`,
      remise: Number(c.remise) > 0 ? `- ${euros(c.remise)}` : "",
      total: euros(c.total),
      prefixe_test: "",
    };
    const templateAtelier = Deno.env.get("EMAILJS_TEMPLATE_ATELIER") ?? "template_6sdud6j";
    const templateClient = Deno.env.get("EMAILJS_TEMPLATE_CLIENT") ?? "template_6sdud6j";
    const emailAtelier = Deno.env.get("EMAIL_ATELIER") ?? "lartiguefabien123@gmail.com";

    const resultats = await Promise.allSettled([
      envoyerEmailJS({ ...params, ...textesEmail("atelier", c.id, c.nom_client), template_id: templateAtelier, to_email: emailAtelier, reply_to: c.email_client }),
      envoyerEmailJS({ ...params, ...textesEmail("client", c.id, c.nom_client), template_id: templateClient, to_email: c.email_client, reply_to: emailAtelier }),
    ]);
    resultats.forEach((r) => r.status === "rejected" && console.error("E-mail non envoyé :", r.reason));
    if (resultats.every((r) => r.status === "rejected")) throw new Error("Aucun e-mail envoyé");
    return true;
  } catch (e) {
    await supabase.from("commandes").update({ email_envoye: false }).eq("id", commandeId);
    throw e;
  }
}
