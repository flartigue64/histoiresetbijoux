/**
 * stripe-webhook
 * Stripe appelle cette fonction lui-même quand un paiement aboutit, expire ou est remboursé.
 * C'est la source la plus fiable : la commande est marquée « payée » (avec la livraison
 * choisie et la remise éventuelle) et, si l'envoi serveur est configuré, les e-mails de
 * confirmation partent même si la cliente ferme son navigateur juste après avoir payé.
 *
 * À déployer SANS vérification JWT (c'est Stripe qui appelle, pas le site) :
 *   supabase functions deploy stripe-webhook --no-verify-jwt
 * L'authenticité de l'appel est vérifiée avec la signature Stripe.
 *
 * Secrets requis : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 * Secret facultatif : EMAILJS_PRIVATE_KEY (active l'envoi des e-mails par le serveur)
 *
 * Événements à cocher dans Stripe (Développeurs > Webhooks) : checkout.session.completed,
 * checkout.session.async_payment_succeeded, checkout.session.expired, charge.refunded.
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { enregistrerPaiement, envoyerEmailsCommande, lireSession } from "../_shared/paiement.ts";
import { appliquerRemboursement } from "../_shared/remboursement.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Méthode non autorisée", { status: 405 });

  const signature = req.headers.get("stripe-signature");
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!signature || !secret) return new Response("Signature manquante", { status: 400 });

  const corps = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(corps, signature, secret, undefined, cryptoProvider);
  } catch (e) {
    console.error("Signature invalide :", e);
    return new Response("Signature invalide", { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const resume = event.data.object as Stripe.Checkout.Session;
        if (resume.payment_status !== "paid") break;
        const session = await lireSession(stripe, resume.id);
        const commandeId = await enregistrerPaiement(supabase, session);
        if (commandeId) await envoyerEmailsCommande(supabase, commandeId);
        break;
      }
      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        const commandeId = session.client_reference_id;
        if (commandeId) {
          await supabase
            .from("commandes")
            .update({ statut: "expiree" })
            .eq("id", commandeId)
            .eq("stripe_session_id", session.id)
            .eq("statut", "en_attente");
        }
        break;
      }
      case "charge.refunded": {
        // Remboursement fait depuis Stripe ou depuis le bouton de l'admin
        const resultat = await appliquerRemboursement(stripe, supabase, event.data.object as Stripe.Charge);
        if (resultat?.email === false) throw new Error("E-mail de remboursement non envoyé"); // Stripe réessaiera
        break;
      }
      default:
        break; // autres événements ignorés
    }
  } catch (e) {
    console.error("stripe-webhook :", e);
    return new Response("Erreur de traitement", { status: 500 }); // Stripe réessaiera
  }

  return new Response(JSON.stringify({ recu: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
