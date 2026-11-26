/**
 * produits.js
 * Crée le client Supabase et charge le catalogue produits.
 *
 * La clé ci-dessous est la clé PUBLIQUE (publishable) de Supabase : elle est faite
 * pour être visible dans le navigateur. La sécurité repose sur les règles RLS de la
 * base (lecture seule des produits pour les visiteurs, écriture réservée aux admins).
 * Ne jamais mettre ici la clé "service_role" / "secret".
 *
 * Le chargement est asynchrone : les autres scripts utilisent quandPret()
 * pour tout ce qui a besoin de PRODUITS.
 */

const SUPABASE_URL = "https://ylqfehmmqsvmidycttfj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_mdux7uhIZ9ae88oIJOFkGA_2aci9S1G";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const COLONNES_PRODUITS = "id, nom, slug, categorie, prix, description, image_url, images, details, tag, favori, stock, created_at";

let PRODUITS = [];
let PRODUITS_ERREUR = false;
let _produitsCharges = false;

async function chargerProduits() {
  try {
    const { data, error } = await supabaseClient
      .from("produits")
      .select(COLONNES_PRODUITS)
      .order("nom", { ascending: true });

    if (error) throw error;
    PRODUITS = Array.isArray(data) ? data : [];
  } catch (error) {
    console.error("Impossible de charger les produits :", error);
    PRODUITS = [];
    PRODUITS_ERREUR = true;
  }

  _produitsCharges = true;
  document.dispatchEvent(new CustomEvent("produits:prets"));
}

/**
 * Retourne un produit à partir de son "slug" (l'identifiant lisible utilisé
 * dans les URLs et le panier, ex: "collier-aurore"), ou undefined.
 */
function trouverProduit(slug) {
  return PRODUITS.find((p) => p.slug === slug);
}

/** Quantité encore disponible (stock vide = pas de limite, pièces réalisées à la demande). */
function stockDisponible(p) {
  if (!p || p.stock === null || p.stock === undefined) return Infinity;
  return Math.max(0, Number(p.stock) || 0);
}

/**
 * Appelle callback() une seule fois, dès que le DOM est prêt ET que les produits sont chargés.
 */
function quandPret(callback) {
  let domPret = document.readyState !== "loading";
  let fait = false;

  function tenter() {
    if (!fait && domPret && _produitsCharges) {
      fait = true;
      callback();
    }
  }

  if (!domPret) {
    document.addEventListener("DOMContentLoaded", () => {
      domPret = true;
      tenter();
    });
  }

  document.addEventListener("produits:prets", tenter, { once: true });
  tenter();
}

chargerProduits();
