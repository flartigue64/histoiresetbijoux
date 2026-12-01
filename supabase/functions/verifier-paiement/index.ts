/**
 * verifier-paiement
 * Appelée par la page panier au retour de Stripe, avec { session_id }.
 * Interroge Stripe directement : seul un paiement réellement encaissé renvoie paye: true.
 * Marque aussi la commande comme payée (sans risque si le webhook l'a déjà fait).
 *
 * E-mails de confirmation :
 *  - si le secret EMAILJS_PRIVATE_KEY est défini, ils sont envoyés ici par le serveur
 *    (ou l'ont déjà été par le webhook) : aucune donnée personnelle n'est renvoyée au navigateur ;
 *  - sinon (ancien fonctionnement), le récapitulatif est renvoyé UNE SEULE FOIS, au premier
 *    appel, pour que le navigateur envoie les e-mails via EmailJS.
 *
 * Secrets requis : STRIPE_SECRET_KEY — facultatif : EMAILJS_PRIVATE_KEY
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { enregistrerPaiement, envoyerEmailsCommande, lireSession } from "../_shared/paiement.ts";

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
      session = await lireSession(stripe, sessionId);
    } catch {
      return json({ paye: false });
    }

    const commandeId = await enregistrerPaiement(supabase, session);
    if (!commandeId) return json({ paye: false });

    // Envoi par le serveur (si configuré). Un échec n'empêche pas de confirmer le paiement :
    // le webhook Stripe réessaiera l'envoi.
    // email_ok indique à la page s'il faut annoncer « e-mail de confirmation envoyé ».
    let envoiServeur: true | null = null;
    try {
      envoiServeur = await envoyerEmailsCommande(supabase, commandeId);
    } catch (e) {
      console.error("E-mails non envoyés depuis verifier-paiement :", e);
      return json({ paye: true, envoyer_emails: false, email_ok: false });
    }
    if (envoiServeur) return json({ paye: true, envoyer_emails: false, email_ok: true });

    // Ancien fonctionnement : on « réserve » l'envoi de façon atomique, un seul appel peut gagner.
    const { data: commande, error: errCommande } = await supabase
      .from("commandes")
      .update({ email_envoye: true })
      .eq("id", commandeId)
      .eq("email_envoye", false)
      .select("id, nom_client, email_client, adresse, sous_total, livraison, remise, total, mode_livraison")
      .maybeSingle();
    if (errCommande) throw errCommande;
    if (!commande) return json({ paye: true, envoyer_emails: false, email_ok: true }); // déjà envoyés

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
