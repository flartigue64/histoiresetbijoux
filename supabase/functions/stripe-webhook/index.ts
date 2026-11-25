/**
 * stripe-webhook
 * Stripe appelle cette fonction lui-même quand un paiement aboutit ou expire.
 * C'est la source la plus fiable : la commande est marquée "payée" même si la cliente
 * ferme son navigateur avant de revenir sur le site.
 *
 * À déployer SANS vérification JWT (c'est Stripe qui appelle, pas le site) :
 *   supabase functions deploy stripe-webhook --no-verify-jwt
 * L'authenticité de l'appel est vérifiée avec la signature Stripe.
 *
 * Secrets requis : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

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
    event = await stripe.webhooks.constructEventAsync(
      corps,
      signature,
      secret,
      undefined,
      cryptoProvider,
    );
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
        const session = event.data.object as Stripe.Checkout.Session;
        const commandeId = session.client_reference_id;
        if (commandeId && session.payment_status === "paid") {
          await supabase
            .from("commandes")
            .update({
              statut: "payee",
              paye_le: new Date().toISOString(),
              stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null,
            })
            .eq("id", commandeId)
            .eq("stripe_session_id", session.id)
            .in("statut", ["en_attente", "expiree", "annulee"]); // ne jamais faire revenir une commande préparée/expédiée à "payée"
        }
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
