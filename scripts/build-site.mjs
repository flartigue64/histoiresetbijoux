/**
 * build-site.mjs — prépare le dossier public/ publié par GitLab Pages.
 *
 *  1. copie les pages HTML, assets/css et assets/js (rien d'autre n'est publié) ;
 *  2. renseigne l'adresse du site dans 404.html (balise <base>) ;
 *  3. génère sitemap.xml (pages + une entrée par produit lu dans Supabase) et robots.txt.
 *
 * Adresse du site : variable SITE_URL si définie (ex. nom de domaine personnalisé),
 * sinon CI_PAGES_URL fournie par GitLab. Lancement local : SITE_URL=http://localhost:5500 node scripts/build-site.mjs
 * Aucune dépendance : Node 18+ suffit.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SORTIE = path.join(RACINE, "public");
const BASE = (process.env.SITE_URL || process.env.CI_PAGES_URL || "").replace(/\/+$/, "");

const PAGES_PUBLIQUES = [
  { fichier: "index.html", priorite: "1.0", frequence: "weekly" },
  { fichier: "boutique.html", priorite: "0.9", frequence: "daily" },
  { fichier: "contact.html", priorite: "0.5", frequence: "yearly" },
  { fichier: "cgv.html", priorite: "0.2", frequence: "yearly" },
  { fichier: "mentions-legales.html", priorite: "0.2", frequence: "yearly" },
];
const PAGES_PRIVEES = ["admin.html", "panier.html", "avis.html"];

const echapperXML = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function copierSite() {
  await fs.rm(SORTIE, { recursive: true, force: true });
  await fs.mkdir(path.join(SORTIE, "assets"), { recursive: true });
  for (const f of await fs.readdir(RACINE)) {
    if (f.endsWith(".html")) await fs.copyFile(path.join(RACINE, f), path.join(SORTIE, f));
  }
  for (const dossier of ["css", "js"]) {
    await fs.cp(path.join(RACINE, "assets", dossier), path.join(SORTIE, "assets", dossier), { recursive: true });
  }
}

async function lireProduits() {
  const code = await fs.readFile(path.join(RACINE, "assets/js/produits.js"), "utf8");
  const url = code.match(/SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const cle = code.match(/SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  if (!url || !cle) throw new Error("Adresse ou clé Supabase introuvable dans produits.js");
  const rep = await fetch(`${url}/rest/v1/produits?select=slug,nom,image_url,created_at&order=nom`, {
    headers: { apikey: cle },
    signal: AbortSignal.timeout(15000),
  });
  if (!rep.ok) throw new Error(`Supabase a répondu ${rep.status}`);
  return rep.json();
}

async function genererReferencement() {
  if (!BASE) {
    console.warn("Ni SITE_URL ni CI_PAGES_URL : sitemap.xml non généré.");
    return;
  }
  let produits = [];
  try {
    produits = await lireProduits();
  } catch (e) {
    console.warn("Produits non lus, sitemap limité aux pages fixes :", e.message);
  }
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const entrees = [
    ...PAGES_PUBLIQUES.map((p) => `  <url>
    <loc>${echapperXML(p.fichier === "index.html" ? `${BASE}/` : `${BASE}/${p.fichier}`)}</loc>
    <lastmod>${aujourdhui}</lastmod>
    <changefreq>${p.frequence}</changefreq>
    <priority>${p.priorite}</priority>
  </url>`),
    ...produits.filter((p) => /^[a-z0-9-]+$/.test(p.slug)).map((p) => `  <url>
    <loc>${echapperXML(`${BASE}/produit.html?id=${p.slug}`)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>${p.image_url && p.image_url.startsWith("https://") ? `
    <image:image><image:loc>${echapperXML(p.image_url)}</image:loc><image:title>${echapperXML(p.nom)}</image:title></image:image>` : ""}
  </url>`),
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
await genererReferencement();
console.log(`Site prêt dans ${path.relative(RACINE, SORTIE)}/ pour ${BASE || "(adresse inconnue)"}`);
