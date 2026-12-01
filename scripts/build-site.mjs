/**
 * build-site.mjs — prépare le dossier public/ publié par GitHub Pages (.github/workflows/pages.yml).
 *
 *  1. copie les pages HTML, assets/css, assets/js et assets/img (rien d'autre n'est publié) ;
 *  2. renseigne l'adresse du site dans 404.html (balise <base>) ;
 *  3. ajoute une image d'aperçu de partage (og:image) aux pages qui n'en ont pas :
 *     la photo de la pièce mise en avant (étoile dans l'admin), sinon la première photo trouvée ;
 *  4. génère une page HTML par produit (produit-<slug>.html) avec titre, description, prix,
 *     photo et données structurées déjà écrits dans la page : Google les lit sans JavaScript ;
 *  5. génère sitemap.xml (pages + pages produits) et robots.txt.
 *
 * Adresse du site : variable SITE_URL si définie (ex. nom de domaine personnalisé),
 * fournie par le workflow GitHub (adresse GitHub Pages ou variable SITE_URL du dépôt). Lancement local : SITE_URL=http://localhost:5500 node scripts/build-site.mjs
 * Aucune dépendance : Node 18+ suffit.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SORTIE = path.join(RACINE, "public");
const BASE = (process.env.SITE_URL || "").replace(/\/+$/, "");
// Remplacées par la table categories (modifiable dans l'admin) quand elle est lisible
let CATEGORIES = { bijoux: "Bijoux", couronnes: "Couronnes de fleurs" };

const PAGES_PUBLIQUES = [
  { fichier: "index.html", priorite: "1.0", frequence: "weekly" },
  { fichier: "boutique.html", priorite: "0.9", frequence: "daily" },
  { fichier: "atelier.html", priorite: "0.6", frequence: "monthly" },
  { fichier: "contact.html", priorite: "0.5", frequence: "yearly" },
  { fichier: "cgv.html", priorite: "0.2", frequence: "yearly" },
  { fichier: "mentions-legales.html", priorite: "0.2", frequence: "yearly" },
];
const PAGES_PRIVEES = ["admin.html", "panier.html", "avis.html", "desinscription.html"];

const echapperXML = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const httpsOuVide = (u) => (typeof u === "string" && /^https:\/\/[^\s"<>]+$/.test(u) ? u : "");
const resumer = (texte, max = 155) => {
  const t = String(texte || "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : t;
};
const prix = (n) => Number(n).toFixed(2).replace(".", ",") + " €";

async function copierSite() {
  await fs.rm(SORTIE, { recursive: true, force: true });
  await fs.mkdir(path.join(SORTIE, "assets"), { recursive: true });
  for (const f of await fs.readdir(RACINE)) {
    if (f.endsWith(".html")) await fs.copyFile(path.join(RACINE, f), path.join(SORTIE, f));
  }
  for (const dossier of ["css", "js", "img"]) {
    await fs.cp(path.join(RACINE, "assets", dossier), path.join(SORTIE, "assets", dossier), { recursive: true });
  }
}

async function lireProduits() {
  const code = await fs.readFile(path.join(RACINE, "assets/js/produits.js"), "utf8");
  const url = code.match(/SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const cle = code.match(/SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  if (!url || !cle) throw new Error("Adresse ou clé Supabase introuvable dans produits.js");
  const colonnes = "slug,nom,categorie,prix,description,image_url,images,stock,favori,created_at";
  const rep = await fetch(`${url}/rest/v1/produits?select=${colonnes}&order=nom`, {
    headers: { apikey: cle },
    signal: AbortSignal.timeout(15000),
  });
  if (!rep.ok) throw new Error(`Supabase a répondu ${rep.status}`);
  const produits = await rep.json();
  try {
    const repCat = await fetch(`${url}/rest/v1/categories?select=slug,nom&order=ordre`, {
      headers: { apikey: cle },
      signal: AbortSignal.timeout(15000),
    });
    if (repCat.ok) {
      const cats = await repCat.json();
      if (Array.isArray(cats) && cats.length) CATEGORIES = Object.fromEntries(cats.map((c) => [c.slug, c.nom]));
    }
  } catch (e) {
    console.warn("Catégories non lues, noms par défaut utilisés :", e.message);
  }
  return produits.filter((p) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug));
}

/** Ajoute og:image (et la carte Twitter) aux pages qui n'ont pas leur propre image. */
async function ajouterImagePartage(produits) {
  const avecPhoto = produits.filter((p) => httpsOuVide(p.image_url));
  const image = httpsOuVide((avecPhoto.find((p) => p.favori) || avecPhoto[0])?.image_url);
  if (!image) return;
  for (const f of await fs.readdir(SORTIE)) {
    if (!f.endsWith(".html")) continue;
    const fichier = path.join(SORTIE, f);
    let html = await fs.readFile(fichier, "utf8");
    if (html.includes('property="og:image"') || !html.includes('property="og:title"')) continue;
    html = html.replace("</head>", `<meta property="og:image" content="${echapperXML(image)}">
<meta name="twitter:card" content="summary_large_image">
</head>`);
    await fs.writeFile(fichier, html);
  }
}

/** Une page statique par produit, à partir du modèle produit.html. */
async function genererPagesProduits(produits) {
  const modele = await fs.readFile(path.join(RACINE, "produit.html"), "utf8");
  for (const p of produits) {
    const urlPage = `${BASE}/produit-${p.slug}.html`;
    const categorie = CATEGORIES[p.categorie] || "";
    const description = resumer(p.description || `${p.nom} — ${categorie.toLowerCase()} fait main à Pau par Histoire et bijoux.`);
    const photos = [httpsOuVide(p.image_url), ...(Array.isArray(p.images) ? p.images.map(httpsOuVide) : [])].filter(Boolean);
    const epuise = p.stock !== null && p.stock !== undefined && Number(p.stock) <= 0;
    const donnees = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: p.nom,
      description,
      sku: p.slug,
      category: categorie,
      brand: { "@type": "Brand", name: "Histoire et bijoux" },
      offers: {
        "@type": "Offer",
        url: urlPage,
        priceCurrency: "EUR",
        price: Number(p.prix).toFixed(2),
        availability: epuise ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition",
      },
    };
    if (photos.length) donnees.image = photos;

    const titre = `${p.nom} — ${categorie} faits main | Histoire et bijoux`;
    const tetes = [
      `<link rel="canonical" href="${echapperXML(urlPage)}">`,
      `<meta property="og:type" content="product">`,
      `<meta property="og:url" content="${echapperXML(urlPage)}">`,
      photos[0] ? `<meta property="og:image" content="${echapperXML(photos[0])}">` : "",
      photos[0] ? `<meta name="twitter:card" content="summary_large_image">` : "",
      `<script type="application/ld+json" id="donnees-produit">${JSON.stringify(donnees).replace(/</g, "\\u003c")}</script>`,
    ].filter(Boolean).join("\n");

    const html = modele
      .replace(/<title>[^<]*<\/title>/, `<title>${echapperXML(titre)}</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${echapperXML(description)}">`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${echapperXML(p.nom)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${echapperXML(description)}">`)
      .replace("</head>", `${tetes}\n</head>`)
      .replace('<body data-page="produit">', `<body data-page="produit" data-slug="${echapperXML(p.slug)}">`)
      .replace('<span id="fil-ariane-nom"></span>', `<span id="fil-ariane-nom">${echapperXML(p.nom)}</span>`)
      .replace('<div class="product-cat" id="produit-categorie"></div>', `<div class="product-cat" id="produit-categorie">${echapperXML(categorie)}</div>`)
      .replace('<h1 id="produit-nom"></h1>', `<h1 id="produit-nom">${echapperXML(p.nom)}</h1>`)
      .replace('<div class="price" id="produit-prix"></div>', `<div class="price" id="produit-prix">${prix(p.prix)}</div>`)
      .replace('<p id="produit-description"></p>', `<p id="produit-description">${echapperXML(p.description || "")}</p>`);
    await fs.writeFile(path.join(SORTIE, `produit-${p.slug}.html`), html);
  }
}

async function genererReferencement(produits) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const entrees = [
    ...PAGES_PUBLIQUES.map((p) => `  <url>
    <loc>${echapperXML(p.fichier === "index.html" ? `${BASE}/` : `${BASE}/${p.fichier}`)}</loc>
    <lastmod>${aujourdhui}</lastmod>
    <changefreq>${p.frequence}</changefreq>
    <priority>${p.priorite}</priority>
  </url>`),
    ...produits.map((p) => {
      const photos = [httpsOuVide(p.image_url), ...(Array.isArray(p.images) ? p.images.map(httpsOuVide) : [])].filter(Boolean);
      return `  <url>
    <loc>${echapperXML(`${BASE}/produit-${p.slug}.html`)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>${photos.map((u) => `
    <image:image><image:loc>${echapperXML(u)}</image:loc><image:title>${echapperXML(p.nom)}</image:title></image:image>`).join("")}
  </url>`;
    }),
  ];
  await fs.writeFile(path.join(SORTIE, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entrees.join("\n")}
</urlset>
`);

  const chemin = new URL(BASE).pathname.replace(/\/+$/, "");
  await fs.writeFile(path.join(SORTIE, "robots.txt"), `User-agent: *
${PAGES_PRIVEES.map((p) => `Disallow: ${chemin}/${p}`).join("\n")}

Sitemap: ${BASE}/sitemap.xml
`);
  console.log(`sitemap.xml : ${entrees.length} adresses (${produits.length} produits).`);
}

async function preparer404() {
  const fichier = path.join(SORTIE, "404.html");
  const html = await fs.readFile(fichier, "utf8");
  // Sans adresse connue, on retire la balise <base> (liens relatifs classiques)
  const remplace = BASE
    ? html.replace("__BASE_URL__", echapperXML(BASE))
    : html.replace(/<base href="__BASE_URL__\/">\n?/, "");
  await fs.writeFile(fichier, remplace);
}

await copierSite();
await preparer404();
if (BASE) {
  let produits = [];
  try {
    produits = await lireProduits();
  } catch (e) {
    console.warn("Produits non lus, pas de pages produits ni de produits dans le sitemap :", e.message);
  }
  await ajouterImagePartage(produits);
  await genererPagesProduits(produits);
  await genererReferencement(produits);
} else {
  console.warn("SITE_URL absente : pages produits et sitemap.xml non générés.");
}
console.log(`Site prêt dans ${path.relative(RACINE, SORTIE)}/ pour ${BASE || "(adresse inconnue)"}`);
