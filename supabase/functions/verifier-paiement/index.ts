/**
 * verifier-paiement
 * Appelée par la page panier au retour de Stripe, avec { session_id }.
 * Interroge Stripe directement : seul un paiement réellement encaissé renvoie paye: true.
 * Marque aussi la commande comme payée (sans risque si le webhook l'a déjà fait).
 *
 * Données personnelles : le récapitulatif (nom, e-mail, adresse) n'est renvoyé
 * qu'UNE SEULE FOIS, au premier appel, pour que le site envoie les e-mails de
 * confirmation. Les appels suivants (rechargement, lien partagé) ne renvoient que
 * { paye: true } : le session_id visible dans l'URL ne permet donc pas de relire
 * les coordonnées de la cliente, ni de redéclencher l'envoi des e-mails.
 *
 * Secrets requis : STRIPE_SECRET_KEY
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  try {
    let sessionId: unknown;
    try {
      ({ session_id: sessionId } = await req.json());
    } catch {
      return json({ paye: false, erreur: "Requête invalide" }, 400);
    }
    if (typeof sessionId !== "string" || !/^cs_[A-Za-z0-9_]{10,250}$/.test(sessionId)) {
      return json({ paye: false, erreur: "Session invalide" }, 400);
    }

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.retrieve(sessionId);
    } catch {
      return json({ paye: false });
    }
    const commandeId = session.client_reference_id;

    if (session.payment_status !== "paid" || !commandeId || session.metadata?.commande_id !== commandeId) {
      return json({ paye: false });
    }

    // La session doit bien être celle enregistrée pour cette commande, avec le bon montant
    const { data: verif, error: errVerif } = await supabase
      .from("commandes")
      .select("id, total, stripe_session_id")
      .eq("id", commandeId)
      .single();
    if (errVerif || !verif) throw errVerif ?? new Error("Commande introuvable");
    if (verif.stripe_session_id !== session.id) return json({ paye: false });
    if (Math.round(Number(verif.total) * 100) !== session.amount_total) {
      console.error("Montant incohérent pour la commande", commandeId);
      return json({ paye: false });
    }

    await supabase
      .from("commandes")
      .update({
        statut: "payee",
        paye_le: new Date().toISOString(),
        stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null,
      })
      .eq("id", commandeId)
      .in("statut", ["en_attente", "expiree", "annulee"]); // ne jamais faire revenir une commande préparée/expédiée à "payée"

    // On « réserve » l'envoi des e-mails de façon atomique : un seul appel peut gagner.
    const { data: commande, error: errCommande } = await supabase
      .from("commandes")
      .update({ email_envoye: true })
      .eq("id", commandeId)
      .eq("email_envoye", false)
      .select("id, nom_client, email_client, adresse, sous_total, livraison, total")
      .maybeSingle();
    if (errCommande) throw errCommande;

    if (!commande) {
      // E-mails déjà envoyés : on confirme le paiement sans renvoyer de données personnelles
      return json({ paye: true, envoyer_emails: false });
    }

    const { data: lignes, error: errLignes } = await supabase
      .from("commande_lignes")
      .select("nom_produit, quantite, prix_unitaire")
      .eq("commande_id", commandeId);
    if (errLignes) throw errLignes;

    return json({ paye: true, envoyer_emails: true, commande, lignes: lignes ?? [] });
  } catch (e) {
    console.error("verifier-paiement :", e);
    return json({ paye: false, erreur: "Vérification impossible" }, 500);
  }
});
