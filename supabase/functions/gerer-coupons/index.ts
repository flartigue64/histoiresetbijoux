/**
 * gerer-coupons
 * Gestion des codes promo Stripe depuis l'admin du site (réservé aux comptes de la table admins).
 *
 * Corps attendu (JSON) :
 *   { action: "lister" }
 *   { action: "creer", code, type: "pourcentage" | "montant", valeur,
 *     minimum?, expire_le? (AAAA-MM-JJ), max_utilisations? }
 *   { action: "desactiver", id }
 *
 * La clé Stripe ne quitte jamais le serveur. Le navigateur envoie seulement le jeton de
 * connexion de l'admin, vérifié ici (compte Supabase Auth + présence dans la table admins).
 *
 * Déploiement : supabase functions deploy gerer-coupons --no-verify-jwt
 * Secrets requis : STRIPE_SECRET_KEY (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont automatiques)
 */
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const CODE_RE = /^[A-Z0-9_-]{3,30}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // 1) Seuls les administrateurs connectés peuvent gérer les codes
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = jeton ? await supabase.auth.getUser(jeton) : { data: null };
  const userId = auth?.user?.id;
  if (!userId) return json({ erreur: "Connexion requise" }, 401);
  const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!admin) return json({ erreur: "Accès refusé" }, 403);

  let corps: Record<string, unknown>;
  try {
    corps = await req.json();
  } catch {
    return json({ erreur: "Requête invalide" }, 400);
  }

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return json({ erreur: "Stripe n'est pas configuré" }, 500);
  const stripe = new Stripe(stripeKey);

  try {
    switch (corps.action) {
      case "lister": {
        const liste = await stripe.promotionCodes.list({ limit: 100 });
        return json({
          mode_test: stripeKey.startsWith("sk_test_"),
          codes: liste.data.map((p) => ({
            id: p.id,
            code: p.code,
            actif: p.active,
            pourcentage: p.coupon.percent_off,
            montant: p.coupon.amount_off !== null ? p.coupon.amount_off / 100 : null,
            minimum: p.restrictions?.minimum_amount ? p.restrictions.minimum_amount / 100 : null,
            expire_le: p.expires_at,
            utilisations: p.times_redeemed,
            max_utilisations: p.max_redemptions,
            cree_le: p.created,
          })),
        });
      }

      case "creer": {
        const code = String(corps.code ?? "").trim().toUpperCase();
        if (!CODE_RE.test(code)) {
          return json({ erreur: "Code invalide : 3 à 30 caractères, lettres sans accent, chiffres, - ou _." }, 400);
        }
        const valeur = Number(corps.valeur);
        const couponParams: Stripe.CouponCreateParams = { duration: "once", name: code };
        if (corps.type === "pourcentage") {
          if (!Number.isFinite(valeur) || valeur < 1 || valeur > 100) {
            return json({ erreur: "Le pourcentage doit être entre 1 et 100." }, 400);
          }
          couponParams.percent_off = Math.round(valeur * 100) / 100;
        } else if (corps.type === "montant") {
          if (!Number.isFinite(valeur) || valeur < 0.5 || valeur > 1000) {
            return json({ erreur: "Le montant doit être entre 0,50 € et 1 000 €." }, 400);
          }
          couponParams.amount_off = Math.round(valeur * 100);
          couponParams.currency = "eur";
        } else {
          return json({ erreur: "Type de réduction invalide." }, 400);
        }

        const promoParams: Stripe.PromotionCodeCreateParams = { coupon: "", code };

        if (corps.minimum !== undefined && corps.minimum !== null && corps.minimum !== "") {
          const minimum = Number(corps.minimum);
          if (!Number.isFinite(minimum) || minimum < 0.5 || minimum > 100000) {
            return json({ erreur: "Montant minimum invalide." }, 400);
          }
          promoParams.restrictions = { minimum_amount: Math.round(minimum * 100), minimum_amount_currency: "eur" };
        }
        if (corps.expire_le) {
          const texte = String(corps.expire_le);
          if (!DATE_RE.test(texte)) return json({ erreur: "Date de fin invalide." }, 400);
          // Valable jusqu'à la fin de la journée choisie (heure de Paris, environ)
          const fin = Math.floor(new Date(`${texte}T23:59:59+01:00`).getTime() / 1000);
          if (!Number.isFinite(fin) || fin <= Math.floor(Date.now() / 1000) + 60) {
            return json({ erreur: "La date de fin doit être dans le futur." }, 400);
          }
          promoParams.expires_at = fin;
        }
        if (corps.max_utilisations !== undefined && corps.max_utilisations !== null && corps.max_utilisations !== "") {
          const max = Number(corps.max_utilisations);
          if (!Number.isInteger(max) || max < 1 || max > 100000) {
            return json({ erreur: "Nombre d'utilisations invalide." }, 400);
          }
          promoParams.max_redemptions = max;
        }

        // Code déjà utilisé par un code actif ?
        const existants = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
        if (existants.data.length) return json({ erreur: "Ce code existe déjà." }, 409);

        const coupon = await stripe.coupons.create(couponParams);
        promoParams.coupon = coupon.id;
        try {
          const promo = await stripe.promotionCodes.create(promoParams);
          return json({ ok: true, id: promo.id });
        } catch (e) {
          await stripe.coupons.del(coupon.id).catch(() => {});
          throw e;
        }
      }

      case "desactiver": {
        const id = String(corps.id ?? "");
        if (!/^promo_[A-Za-z0-9]{5,60}$/.test(id)) return json({ erreur: "Code introuvable." }, 400);
        await stripe.promotionCodes.update(id, { active: false });
        return json({ ok: true });
      }

      default:
        return json({ erreur: "Action inconnue" }, 400);
    }
  } catch (e) {
    console.error("gerer-coupons :", e);
    const message = e instanceof Stripe.errors.StripeInvalidRequestError ? e.message : "Opération impossible";
    return json({ erreur: message }, 400);
  }
});
