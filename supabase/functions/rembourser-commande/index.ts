/**
 * rembourser-commande
 * Bouton « Annuler et rembourser » de l'admin (réservé aux comptes de la table admins).
 *
 * Corps attendu (JSON) : { id }  (identifiant de la commande)
 *
 * Rembourse dans Stripe tout ce qui n'a pas encore été remboursé sur la commande, puis
 * l'enregistre aussitôt (statut « Remboursée », stock remis si elle n'était pas expédiée,
 * e-mail à la cliente). Le webhook charge.refunded fait la même chose de son côté : les deux
 * passages ne font qu'un (un seul e-mail, un seul retour en stock).
 *
 * Déploiement : sans vérification JWT (le jeton de l'admin est vérifié ici).
 * Secrets requis : STRIPE_SECRET_KEY ; EMAILJS_PRIVATE_KEY pour l'e-mail à la cliente.
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { appliquerRemboursement } from "../_shared/remboursement.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const STATUTS_PAYES = ["payee", "preparee", "expediee"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // Seuls les administrateurs connectés peuvent rembourser
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = jeton ? await supabase.auth.getUser(jeton) : { data: null };
  const userId = auth?.user?.id;
  if (!userId) return json({ erreur: "Connexion requise" }, 401);
  const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!admin) return json({ erreur: "Accès refusé" }, 403);

  let id: unknown;
  try {
    ({ id } = await req.json());
  } catch {
    return json({ erreur: "Requête invalide" }, 400);
  }
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return json({ erreur: "Commande invalide" }, 400);

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return json({ erreur: "Stripe n'est pas configuré" }, 500);
  const stripe = new Stripe(stripeKey);

  const { data: c, error } = await supabase
    .from("commandes")
    .select("id, statut, total, rembourse, stripe_payment_intent")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("rembourser-commande :", error);
    return json({ erreur: "Lecture de la commande impossible" }, 500);
  }
  if (!c) return json({ erreur: "Commande introuvable" }, 404);
  if (!STATUTS_PAYES.includes(c.statut)) return json({ erreur: "Cette commande n'est pas payée ou est déjà remboursée." }, 409);
  if (!c.stripe_payment_intent) return json({ erreur: "Paiement Stripe introuvable : remboursez cette commande depuis Stripe." }, 409);

  try {
    // Sans montant : Stripe rembourse tout ce qui reste. La clé d'idempotence évite un double
    // remboursement si le bouton est cliqué deux fois.
    const deja = Math.round(Number(c.rembourse) * 100);
    const remboursement = await stripe.refunds.create(
      { payment_intent: c.stripe_payment_intent, reason: "requested_by_customer", metadata: { commande_id: c.id } },
      { idempotencyKey: `rembourser-${c.id}-${deja}` },
    );
    if (remboursement.status === "failed" || remboursement.status === "canceled") {
      return json({ erreur: "Stripe a refusé le remboursement." }, 502);
    }
    const chargeId = typeof remboursement.charge === "string" ? remboursement.charge : remboursement.charge?.id;
    if (!chargeId) return json({ rembourse: true, stock_remis: false, email: null });
    const charge = await stripe.charges.retrieve(chargeId);
    const resultat = await appliquerRemboursement(stripe, supabase, charge);
    return json({ rembourse: true, stock_remis: resultat?.stock_remis ?? false, email: resultat?.email ?? null });
  } catch (e) {
    console.error("rembourser-commande :", e);
    const msg = e instanceof Stripe.errors.StripeError && e.code === "charge_already_refunded"
      ? "Ce paiement est déjà entièrement remboursé dans Stripe."
      : "Le remboursement n'a pas pu être fait. Réessayez, ou remboursez depuis Stripe.";
    return json({ erreur: msg }, 502);
  }
});
