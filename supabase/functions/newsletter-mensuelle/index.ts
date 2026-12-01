/**
 * newsletter-mensuelle
 * Envoie chaque mois aux inscrits de la newsletter les pièces ajoutées au site depuis la
 * lettre précédente. S'il n'y a aucune nouveauté, rien n'est envoyé ce mois-là.
 *
 * Appels :
 *  - planificateur pg_cron (le 1er du mois, toutes les heures de 9 h à 21 h) avec l'en-tête
 *    x-newsletter-secret (secret rangé dans Vault) : { action: "mensuel" }
 *    Le 1er appel prépare la lettre ; chaque appel envoie au plus LOT e-mails, les appels
 *    suivants terminent l'envoi s'il y a beaucoup d'inscrits.
 *  - admin connecté (jeton Supabase Auth + table admins) :
 *      { action: "apercu" } : nouveautés qui partiront, nombre d'inscrits, derniers envois
 *      { action: "test" }   : envoie la lettre à l'adresse de l'admin seulement
 *
 * E-mails envoyés par l'API EmailJS (modèle EMAILJS_TEMPLATE_NEWSLETTER, par défaut
 * « template_newsletter ») avec les variables {{to_email}}, {{titre}}, {{{contenu_html}}}.
 *
 * Déploiement : supabase functions deploy newsletter-mensuelle --no-verify-jwt
 * Secrets : EMAILJS_PRIVATE_KEY, SITE_URL (déjà en place pour le paiement)
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const LOT = 90; // e-mails par appel (EmailJS : environ 1 envoi par seconde, la fonction a 150 s)
const PAUSE_MS = 1100;
const MAX_PRODUITS = 12;
const NOM = "Histoire et bijoux";
const SITE = (Deno.env.get("SITE_URL") ?? "https://flartigue64.github.io/histoiresetbijoux").replace(/\/+$/, "");
const EMAIL_ATELIER = Deno.env.get("EMAIL_ATELIER") ?? "lartiguefabien123@gmail.com";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Produit = { nom: string; slug: string; prix: number; categorie: string; description: string | null; image: string | null };

// Noms des catégories (table categories, modifiable dans l'admin), rechargés à chaque appel
let NOMS_CATEGORIES = new Map<string, string>([["bijoux", "Bijoux"], ["couronnes", "Couronnes de fleurs"]]);
async function chargerCategories() {
  const { data, error } = await supabase.from("categories").select("slug, nom");
  if (!error && data?.length) NOMS_CATEGORIES = new Map(data.map((c) => [String(c.slug), String(c.nom)]));
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const euros = (n: unknown) => Number(n).toFixed(2).replace(".", ",") + " €";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function nouveautes(depuis: string): Promise<Produit[]> {
  const { data, error } = await supabase
    .from("produits")
    .select("nom, slug, prix, categorie, description, image_url, images, created_at")
    .gt("created_at", depuis)
    .or("stock.is.null,stock.gt.0")
    .order("created_at", { ascending: false })
    .limit(MAX_PRODUITS);
  if (error) throw error;
  return (data ?? []).map(versProduit);
}

async function dernieresPieces(n: number): Promise<Produit[]> {
  const { data, error } = await supabase
    .from("produits")
    .select("nom, slug, prix, categorie, description, image_url, images, created_at")
    .or("stock.is.null,stock.gt.0")
    .order("created_at", { ascending: false })
    .limit(n);
  if (error) throw error;
  return (data ?? []).map(versProduit);
}

function versProduit(p: Record<string, unknown>): Produit {
  const images = Array.isArray(p.images) ? (p.images as string[]) : [];
  const image = [p.image_url as string, ...images].find((u) => typeof u === "string" && u.startsWith("https://")) ?? null;
  const description = typeof p.description === "string" ? p.description.trim() : "";
  return {
    nom: String(p.nom),
    slug: String(p.slug),
    prix: Number(p.prix),
    categorie: String(p.categorie),
    description: description.length > 160 ? description.slice(0, 157).trimEnd() + "…" : description || null,
    image,
  };
}

function moisCourant() {
  return new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "Europe/Paris" });
}

function construireLettre(produits: Produit[], lienDesinscription: string, test = false) {
  const titre = `${test ? "[TEST] " : ""}Les nouveautés de l'atelier · ${moisCourant()}`;
  const cartes = produits.map((p) => {
    // Page fixe de la fiche (une pièce ajoutée depuis la dernière publication est redirigée par 404.html)
    const lien = `${SITE}/produit-${encodeURIComponent(p.slug)}.html`;
    const img = p.image
      ? `<a href="${esc(lien)}"><img src="${esc(p.image)}" alt="${esc(p.nom)}" width="140" style="display:block;width:140px;height:140px;object-fit:cover;border-radius:6px;border:0;"></a>`
      : "";
    return `<tr><td style="padding:14px 0;border-bottom:1px solid #e6dfd2;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
${img ? `<td width="140" valign="top" style="padding-right:16px;">${img}</td>` : ""}
<td valign="top" style="font-family:Georgia,serif;color:#24302a;">
<div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#8a7a5c;">${esc(NOMS_CATEGORIES.get(p.categorie) ?? "")}</div>
<div style="font-size:19px;margin:4px 0 6px;"><a href="${esc(lien)}" style="color:#24302a;text-decoration:none;">${esc(p.nom)}</a></div>
${p.description ? `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#55605a;">${esc(p.description)}</div>` : ""}
<div style="font-family:Arial,sans-serif;font-size:15px;margin-top:8px;"><strong>${euros(p.prix)}</strong> · <a href="${esc(lien)}" style="color:#8a6d2f;">Voir la pièce</a></div>
</td></tr></table></td></tr>`;
  }).join("\n");

  const html = `<div style="background:#f6f1e7;padding:24px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;">
<tr><td style="padding:28px 28px 8px;text-align:center;font-family:Georgia,serif;">
<div style="font-size:26px;color:#24302a;">${NOM}</div>
<div style="font-size:14px;color:#8a7a5c;margin-top:6px;">Bijoux et couronnes de fleurs faits main à Pau</div>
</td></tr>
<tr><td style="padding:12px 28px 0;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#24302a;">
<p>Bonjour,</p>
<p>${produits.length > 1 ? `Voici les ${produits.length} nouvelles pièces arrivées` : "Voici la nouvelle pièce arrivée"} à l'atelier ce mois-ci. Chaque création est unique ou en petite série : n'attendez pas trop si l'une d'elles vous plaît !</p>
</td></tr>
<tr><td style="padding:0 28px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${cartes}</table></td></tr>
<tr><td style="padding:24px 28px;text-align:center;">
<a href="${esc(SITE)}/boutique.html" style="display:inline-block;background:#24302a;color:#f6f1e7;padding:12px 26px;border-radius:4px;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;">Voir toute la boutique</a>
</td></tr>
<tr><td style="padding:0 28px 28px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#7d867f;text-align:center;">
Vous recevez cet e-mail car vous vous êtes inscrit(e) aux nouvelles de ${NOM} sur notre site.<br>
<a href="${esc(lienDesinscription)}" style="color:#7d867f;">Se désinscrire en un clic</a>
</td></tr>
</table></div>`;
  return { titre, html };
}

async function envoyerEmail(to: string, titre: string, html: string) {
  const rep = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: Deno.env.get("EMAILJS_SERVICE_ID") ?? "service_ui36rdd",
      template_id: Deno.env.get("EMAILJS_TEMPLATE_NEWSLETTER") ?? "template_newsletter",
      user_id: Deno.env.get("EMAILJS_PUBLIC_KEY") ?? "zwpdfuigCTIuggkSf",
      accessToken: Deno.env.get("EMAILJS_PRIVATE_KEY"),
      template_params: { to_email: to, titre, contenu_html: html, reply_to: EMAIL_ATELIER },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!rep.ok) {
    const err = new Error(`EmailJS a répondu ${rep.status} : ${await rep.text()}`) as Error & { status: number };
    err.status = rep.status;
    throw err;
  }
}

/** Envoi mensuel (appelé par le planificateur) */
async function envoiMensuel() {
  if (!Deno.env.get("EMAILJS_PRIVATE_KEY")) return { erreur: "EMAILJS_PRIVATE_KEY manquant" };

  let { data: envoi, error } = await supabase
    .from("newsletter_envois").select("*").eq("statut", "en_cours").order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;

  if (!envoi) {
    const { data: dernier, error: e2 } = await supabase
      .from("newsletter_envois").select("cree_le").order("id", { ascending: false }).limit(1).maybeSingle();
    if (e2) throw e2;
    const maintenant = new Date();
    const debutMois = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1));
    if (dernier && new Date(dernier.cree_le) >= debutMois) return { message: "Lettre du mois déjà traitée" };

    const depuis = dernier?.cree_le ?? new Date(maintenant.getTime() - 31 * 864e5).toISOString();
    const produits = await nouveautes(depuis);
    const { data: cree, error: e3 } = await supabase
      .from("newsletter_envois")
      .insert({
        depuis,
        produits,
        statut: produits.length ? "en_cours" : "termine",
        termine_le: produits.length ? null : maintenant.toISOString(),
      })
      .select("*").single();
    if (e3) throw e3;
    if (!produits.length) return { message: "Aucune nouveauté ce mois-ci : rien n'est envoyé" };
    envoi = cree;
  }

  const produits = envoi.produits as Produit[];
  const { data: abonnes, error: e4 } = await supabase
    .from("newsletter")
    .select("id, email, desinscription_token")
    .or(`derniere_lettre.is.null,derniere_lettre.neq.${envoi.id}`)
    .order("id")
    .limit(LOT);
  if (e4) throw e4;

  let envoyes = 0;
  let arret = "";
  for (const a of abonnes ?? []) {
    const { titre, html } = construireLettre(produits, `${SITE}/desinscription.html?t=${a.desinscription_token}`);
    try {
      await envoyerEmail(a.email, titre, html);
      envoyes++;
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      console.error("Lettre non envoyée à l'inscrit", a.id, String(e));
      // Quota ou panne passagère : on s'arrête, l'appel de l'heure suivante reprendra
      if (status === 429 || status >= 500 || status === 0) { arret = String(e); break; }
      // Autre refus (adresse invalide...) : on n'insiste pas pour cette adresse
    }
    await supabase.from("newsletter").update({ derniere_lettre: envoi.id }).eq("id", a.id);
    await pause(PAUSE_MS);
  }

  const { count: restants } = await supabase
    .from("newsletter")
    .select("id", { count: "exact", head: true })
    .or(`derniere_lettre.is.null,derniere_lettre.neq.${envoi.id}`);
  await supabase
    .from("newsletter_envois")
    .update({
      nb_envoyes: envoi.nb_envoyes + envoyes,
      ...(restants ? {} : { statut: "termine", termine_le: new Date().toISOString() }),
    })
    .eq("id", envoi.id);
  return { envoi: envoi.id, envoyes, restants: restants ?? 0, ...(arret ? { arret } : {}) };
}

async function depuisDerniereLettre() {
  const { data } = await supabase.from("newsletter_envois").select("cree_le").order("id", { ascending: false }).limit(1).maybeSingle();
  return data?.cree_le ?? new Date(Date.now() - 31 * 864e5).toISOString();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* corps vide */ }

  try {
    await chargerCategories();
    // 1) Planificateur
    const secret = req.headers.get("x-newsletter-secret");
    if (secret) {
      const { data: ok } = await supabase.rpc("verifier_secret_newsletter", { p_secret: secret });
      if (ok !== true) return json({ erreur: "Accès refusé" }, 403);
      const resultat = await envoiMensuel();
      console.log("Newsletter mensuelle :", JSON.stringify(resultat));
      return json(resultat);
    }

    // 2) Admin connecté
    const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth } = jeton ? await supabase.auth.getUser(jeton) : { data: null };
    const user = auth?.user;
    if (!user) return json({ erreur: "Connexion requise" }, 401);
    const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!admin) return json({ erreur: "Accès refusé" }, 403);

    const depuis = await depuisDerniereLettre();

    if (corps.action === "apercu") {
      const [produits, { count }, { data: envois }] = await Promise.all([
        nouveautes(depuis),
        supabase.from("newsletter").select("id", { count: "exact", head: true }),
        supabase.from("newsletter_envois").select("cree_le, statut, nb_envoyes, produits").order("id", { ascending: false }).limit(3),
      ]);
      const now = new Date();
      const prochain = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 8, 17));
      return json({
        abonnes: count ?? 0,
        depuis,
        prochain: prochain.toISOString(),
        produits: produits.map((p) => ({ nom: p.nom, prix: p.prix })),
        envois: (envois ?? []).map((e) => ({ ...e, produits: Array.isArray(e.produits) ? e.produits.length : 0 })),
        emails_actifs: Boolean(Deno.env.get("EMAILJS_PRIVATE_KEY")),
      });
    }

    if (corps.action === "test") {
      if (!Deno.env.get("EMAILJS_PRIVATE_KEY")) return json({ erreur: "L'envoi des e-mails par le serveur n'est pas activé" }, 500);
      if (!user.email) return json({ erreur: "Votre compte n'a pas d'adresse e-mail" }, 400);
      let produits = await nouveautes(depuis);
      const exemple = !produits.length;
      if (exemple) produits = await dernieresPieces(3);
      if (!produits.length) return json({ erreur: "Aucune pièce en boutique" }, 400);
      const { titre, html } = construireLettre(produits, `${SITE}/desinscription.html`, true);
      try {
        await envoyerEmail(user.email, titre, html);
      } catch (e) {
        console.error("Test newsletter :", String(e));
        const status = (e as { status?: number }).status;
        return json({
          erreur: status === 400 || status === 404
            ? "EmailJS refuse l'envoi : vérifiez que le modèle « template_newsletter » existe (voir l'artéfact)."
            : "L'envoi a échoué, merci de réessayer.",
        }, 502);
      }
      return json({ envoye_a: user.email, exemple, produits: produits.length });
    }

    return json({ erreur: "Action inconnue" }, 400);
  } catch (e) {
    console.error("newsletter-mensuelle :", e);
    return json({ erreur: "Erreur interne" }, 500);
  }
});
