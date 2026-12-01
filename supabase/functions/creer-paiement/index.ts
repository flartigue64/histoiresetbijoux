/**
 * creer-paiement
 * Reçoit { nom, email, adresse, cgv, articles: [{ slug, quantite }], code_promo? } depuis panier.html.
 * Ou { action: "verifier_code", code } pour vérifier un code promo avant de commander.
 *
 * Tout est fait CÔTÉ SERVEUR (clé service_role) :
 *   - validation des coordonnées et des quantités ;
 *   - lecture des VRAIS prix et du stock dans la table produits (le navigateur n'envoie aucun prix) ;
 *   - création de la commande (statut "en_attente") et de ses lignes ;
 *   - création de la session Stripe Checkout (avec facture PDF), puis renvoi de son URL.
 * Le stock est réservé pendant le paiement (fonction creer_commande_reservee de la base : deux
 * clientes ne peuvent pas payer la même dernière pièce), puis décompté quand la commande passe
 * à "payee" (trigger decompter_stock).
 *
 * Le navigateur n'a plus aucun droit d'écriture sur commandes / commande_lignes :
 * impossible d'ajouter des articles non payés à une commande.
 *
 * Livraison : la cliente choisit sur la page Stripe entre Colissimo et la remise en main propre.
 * Frais, seuil de gratuité et main propre sont lus dans la table reglages_boutique (modifiables
 * dans l'admin, et affichés par le panier à partir de la même table).
 * Les codes promo créés dans Stripe sont acceptés.
 * Le mode choisi, les frais réels et la remise sont recopiés dans la commande après paiement.
 *
 * Secrets requis : STRIPE_SECRET_KEY, SITE_URL
 * (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.)
 */
import Stripe from "npm:stripe@17";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

// Réglages de livraison par défaut (utilisés seulement si la table reglages_boutique est illisible)
const REGLAGES_DEFAUT = {
  livraison_frais: 4.9,
  livraison_offerte_des: 60 as number | null,
  main_propre: true,
  main_propre_libelle: "Remise en main propre à Pau (sur rendez-vous)",
};
const MAX_ARTICLES_DIFFERENTS = 50;
const MAX_QUANTITE = 99;
const MAX_TENTATIVES_PAR_EMAIL = 8; // commandes créées sur 15 minutes (anti-abus)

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

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CODE_RE = /^[A-Z0-9_-]{3,30}$/;

/** Réglages de livraison modifiables dans l'admin (valeurs par défaut si la table est illisible). */
async function lireReglages(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("reglages_boutique")
    .select("livraison_frais, livraison_offerte_des, main_propre, main_propre_libelle")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) {
    console.error("Réglages illisibles, valeurs par défaut utilisées :", error);
    return REGLAGES_DEFAUT;
  }
  return data;
}

/** Message affiché quand la quantité demandée n'est plus disponible. */
function messageStock(nom: string, stock: number, disponible: number) {
  if (stock <= 0) return `« ${nom} » est épuisé, merci de le retirer du panier.`;
  if (disponible <= 0) {
    return `« ${nom} » est en cours de paiement par une autre personne. Il sera de nouveau disponible dans une demi-heure si le paiement n'aboutit pas.`;
  }
  return `Il ne reste que ${disponible} exemplaire${disponible > 1 ? "s" : ""} disponible${disponible > 1 ? "s" : ""} de « ${nom} ».`;
}

/** Cherche un code promo utilisable. Renvoie le code Stripe, ou un message d'erreur. */
async function trouverCodePromo(stripe: Stripe, code: string) {
  if (!CODE_RE.test(code)) return { erreur: "Ce code promo n'existe pas." };
  const liste = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
  const promo = liste.data[0];
  const maintenant = Math.floor(Date.now() / 1000);
  if (!promo || !promo.coupon.valid) return { erreur: "Ce code promo n'existe pas." };
  if (promo.expires_at && promo.expires_at < maintenant) return { erreur: "Ce code promo a expiré." };
  if (promo.max_redemptions && promo.times_redeemed >= promo.max_redemptions) {
    return { erreur: "Ce code promo a déjà été utilisé le nombre de fois prévu." };
  }
  return { promo };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  let corps: Record<string, unknown>;
  try {
    corps = await req.json();
  } catch {
    return json({ erreur: "Requête invalide" }, 400);
  }

  // 0) Vérification d'un code promo depuis le panier (aucune commande créée)
  if (corps.action === "verifier_code") {
    try {
      const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
      const resultat = await trouverCodePromo(stripe, texte(corps.code).toUpperCase());
      if (!resultat.promo) return json({ valide: false, erreur: resultat.erreur });
      const p = resultat.promo;
      return json({
        valide: true,
        code: p.code,
        pourcentage: p.coupon.percent_off,
        montant: p.coupon.amount_off !== null ? p.coupon.amount_off / 100 : null,
        minimum: p.restrictions?.minimum_amount ? p.restrictions.minimum_amount / 100 : null,
      });
    } catch (e) {
      console.error("verifier_code :", e);
      return json({ valide: false, erreur: "Vérification du code impossible, merci de réessayer." }, 500);
    }
  }

  // 1) Validation des coordonnées
  const nom = texte(corps.nom);
  const email = texte(corps.email).toLowerCase();
  const adresse = texte(corps.adresse);
  if (nom.length < 1 || nom.length > 200) return json({ erreur: "Nom invalide" }, 400);
  if (email.length < 3 || email.length > 320 || !EMAIL_RE.test(email)) {
    return json({ erreur: "Adresse e-mail invalide" }, 400);
  }
  if (adresse.length < 5 || adresse.length > 1000) return json({ erreur: "Adresse de livraison invalide" }, 400);
  if (corps.cgv !== true) return json({ erreur: "Les conditions générales de vente doivent être acceptées" }, 400);

  // 2) Validation du panier (on regroupe les doublons)
  if (!Array.isArray(corps.articles) || corps.articles.length === 0) {
    return json({ erreur: "Panier vide" }, 400);
  }
  if (corps.articles.length > MAX_ARTICLES_DIFFERENTS) return json({ erreur: "Panier trop volumineux" }, 400);

  const quantites = new Map<string, number>();
  for (const a of corps.articles as Array<Record<string, unknown>>) {
    const slug = texte(a?.slug);
    const quantite = Number(a?.quantite);
    if (!SLUG_RE.test(slug) || slug.length > 120) return json({ erreur: "Produit invalide" }, 400);
    if (!Number.isInteger(quantite) || quantite < 1 || quantite > MAX_QUANTITE) {
      return json({ erreur: "Quantité invalide" }, 400);
    }
    const total = (quantites.get(slug) ?? 0) + quantite;
    if (total > MAX_QUANTITE) return json({ erreur: "Quantité invalide" }, 400);
    quantites.set(slug, total);
  }

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const siteUrl = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
    if (!stripeKey) throw new Error("Secret STRIPE_SECRET_KEY manquant");
    if (!siteUrl) throw new Error("Secret SITE_URL manquant");

    const stripe = new Stripe(stripeKey);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    // 3) Anti-abus : nombre de tentatives récentes pour cet e-mail
    // (une nouvelle tentative annule la précédente : on compte donc aussi les annulées)
    const depuis = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from("commandes")
      .select("id", { count: "exact", head: true })
      .eq("email_client", email)
      .in("statut", ["en_attente", "annulee"])
      .gte("created_at", depuis);
    if ((count ?? 0) >= MAX_TENTATIVES_PAR_EMAIL) {
      return json({ erreur: "Trop de tentatives, merci de réessayer dans quelques minutes." }, 429);
    }

    // 4) Vrais prix depuis la base
    const slugs = [...quantites.keys()];
    const { data: produits, error: errProduits } = await supabase
      .from("produits")
      .select("id, slug, nom, prix, image_url, stock")
      .in("slug", slugs);
    if (errProduits || !produits) throw errProduits ?? new Error("Produits illisibles");
    const parSlug = new Map(produits.map((p) => [p.slug, p]));

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    const lignes: { produit_id: string; nom_produit: string; quantite: number; prix_unitaire: number }[] = [];
    let sousTotalCentimes = 0;

    for (const [slug, quantite] of quantites) {
      const p = parSlug.get(slug);
      if (!p) return json({ erreur: "Un produit de votre panier n'est plus disponible" }, 409);
      if (p.stock !== null && p.stock !== undefined && quantite > Number(p.stock)) {
        return json({ erreur: messageStock(String(p.nom), Number(p.stock), Number(p.stock)) }, 409);
      }
      const prixCentimes = Math.round(Number(p.prix) * 100);
      if (!Number.isFinite(prixCentimes) || prixCentimes <= 0) {
        throw new Error(`Prix invalide pour le produit ${p.id}`);
      }
      sousTotalCentimes += prixCentimes * quantite;
      lignes.push({ produit_id: slug, nom_produit: String(p.nom), quantite, prix_unitaire: prixCentimes / 100 });

      const image = typeof p.image_url === "string" && p.image_url.startsWith("https://")
        ? [p.image_url]
        : undefined;
      lineItems.push({
        quantity: quantite,
        price_data: {
          currency: "eur",
          unit_amount: prixCentimes,
          product_data: { name: String(p.nom), images: image },
        },
      });
    }

    const reglages = await lireReglages(supabase);
    const seuilCentimes = reglages.livraison_offerte_des === null
      ? null
      : Math.round(Number(reglages.livraison_offerte_des) * 100);
    const fraisLivraison = seuilCentimes !== null && sousTotalCentimes >= seuilCentimes
      ? 0
      : Math.round(Number(reglages.livraison_frais) * 100);

    // Code promo saisi dans le panier (facultatif)
    let promoId: string | null = null;
    const codePromo = texte(corps.code_promo).toUpperCase();
    if (codePromo) {
      const resultat = await trouverCodePromo(stripe, codePromo);
      if (!resultat.promo) return json({ erreur: resultat.erreur }, 400);
      const minimum = resultat.promo.restrictions?.minimum_amount;
      if (minimum && sousTotalCentimes < minimum) {
        return json({
          erreur: `Le code ${codePromo} est valable dès ${(minimum / 100).toFixed(2).replace(".", ",")} € d'articles.`,
        }, 400);
      }
      promoId = resultat.promo.id;
    }

    // 5) Enregistrement de la commande et de ses lignes, avec réservation du stock
    // (livraison et total provisoires : mis à jour après paiement selon le choix fait sur Stripe)
    const { data: reservation, error: errReservation } = await supabase.rpc("creer_commande_reservee", {
      p_commande: {
        nom_client: nom,
        email_client: email,
        adresse,
        sous_total: sousTotalCentimes / 100,
        livraison: fraisLivraison / 100,
        total: (sousTotalCentimes + fraisLivraison) / 100,
      },
      p_lignes: lignes,
    });
    if (errReservation || !reservation) throw errReservation ?? new Error("Commande non créée");
    if (reservation.erreur === "stock") {
      return json({
        erreur: messageStock(String(reservation.nom), Number(reservation.stock), Number(reservation.disponible)),
      }, 409);
    }
    if (reservation.erreur || !reservation.commande_id) {
      return json({ erreur: "Un produit de votre panier n'est plus disponible" }, 409);
    }
    const commande = { id: String(reservation.commande_id) };

    // 6) Session Stripe Checkout (valable 30 minutes)
    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: "payment",
        locale: "fr",
        client_reference_id: commande.id,
        customer_email: email,
        metadata: { commande_id: commande.id },
        line_items: lineItems,
        shipping_options: [
          {
            shipping_rate_data: {
              type: "fixed_amount",
              fixed_amount: { amount: fraisLivraison, currency: "eur" },
              display_name: fraisLivraison === 0 ? "Colissimo suivi (offert)" : "Colissimo suivi",
              delivery_estimate: {
                minimum: { unit: "business_day", value: 2 },
                maximum: { unit: "business_day", value: 5 },
              },
            },
          },
          ...(reglages.main_propre
            ? [{
              shipping_rate_data: {
                type: "fixed_amount" as const,
                fixed_amount: { amount: 0, currency: "eur" },
                display_name: String(reglages.main_propre_libelle).slice(0, 100),
              },
            }]
            : []),
        ],
        // Sécurité 3-D Secure : la banque demande toujours une validation
        // (notification dans l'appli bancaire ou code SMS) avant de débiter la carte
        payment_method_options: { card: { request_three_d_secure: "challenge" } },
        // Codes promo (créés depuis l'admin) : déjà appliqué dans le panier, sinon champ sur la page Stripe
        ...(promoId ? { discounts: [{ promotion_code: promoId }] } : { allow_promotion_codes: true }),
        // Facture PDF générée par Stripe et jointe au reçu envoyé à la cliente
        invoice_creation: {
          enabled: true,
          invoice_data: { description: `Commande Histoire et bijoux ${commande.id.slice(0, 8).toUpperCase()}` },
        },
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
        success_url: `${siteUrl}/panier.html?paiement=ok&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${siteUrl}/panier.html?paiement=annule`,
      });
    } catch (e) {
      await supabase.from("commandes").update({ statut: "annulee" }).eq("id", commande.id);
      throw e;
    }

    await supabase
      .from("commandes")
      .update({ stripe_session_id: session.id })
      .eq("id", commande.id);

    return json({ url: session.url });
  } catch (e) {
    console.error("creer-paiement :", e);
    return json({ erreur: "Impossible de démarrer le paiement" }, 500);
  }
});
