/**
 * produits.js
 * Charge le catalogue produits depuis Supabase (remplace l'ancien tableau en dur).
 *
 * ⚠️ À FAIRE : remplace SUPABASE_URL et SUPABASE_ANON_KEY par les valeurs de
 * ton projet (Supabase → Settings → API → Project URL / anon public key).
 *
 * Le chargement est asynchrone (appel réseau), contrairement à l'ancien
 * tableau PRODUITS qui était disponible instantanément. Les autres scripts
 * (main.js, panier.js, produit-detail.js) doivent donc attendre que les
 * produits soient prêts avant de les utiliser : utilise la fonction
 * quandPret() plutôt que document.addEventListener("DOMContentLoaded", ...)
 * pour tout ce qui a besoin de PRODUITS.
 */

const SUPABASE_URL = "https://ylqfehmmqsvmidycttfj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_mdux7uhIZ9ae88oIJOFkGA_2aci9S1G";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let PRODUITS = [];
let _produitsCharges = false;

async function chargerProduits() {
  const { data, error } = await supabaseClient
    .from("produits")
    .select("*")
    .order("nom", { ascending: true });

  if (error) {
    console.error("Impossible de charger les produits :", error);
    PRODUITS = [];
  } else {
    PRODUITS = data;

    console.log("PRODUITS récupérés :", PRODUITS);
    console.log("Nombre de produits :", PRODUITS.length);
  }

  _produitsCharges = true;
  document.dispatchEvent(new CustomEvent("produits:prets"));
}

/**
 * Retourne un produit à partir de son "slug" (l'identifiant lisible utilisé
 * dans les URLs et le panier, ex: "collier-aurore"), ou undefined.
 * Le slug n'est pas le même champ que l'id (qui est un UUID généré par Supabase).
 */
function trouverProduit(slug) {
  return PRODUITS.find((p) => p.slug === slug);
}

/**
 * Appelle callback() dès que le DOM est prêt ET que les produits sont chargés.
 * À utiliser à la place de "DOMContentLoaded" pour tout code qui lit PRODUITS.
 */
function quandPret(callback) {
  let domPret = document.readyState !== "loading";

  function tenter() {
    if (domPret && _produitsCharges) callback();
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