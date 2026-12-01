/**
 * publier-site
 * Relance la publication du site (workflow GitHub « Publier le site », .github/workflows/pages.yml)
 * pour mettre à jour les pages fixes produit-….html et sitemap.xml.
 *
 * Appelée par :
 *  - l'admin (bouton « Publier les changements » et affichage de l'état) : jeton de connexion vérifié,
 *    compte présent dans la table admins ;
 *  - la base, 10 minutes après la dernière modification (pg_cron + pg_net) : en-tête
 *    x-notification-secret (secret « newsletter_cron » rangé dans Vault).
 *
 * Corps (JSON) : { action: "publier" } ou { action: "etat" }
 *
 * Déploiement : sans vérification JWT (vérifiée ici).
 * Secrets : GITHUB_TOKEN_PUBLICATION (clé GitHub « fine-grained » limitée au dépôt, permission
 * Actions : Read and write). Facultatifs : GITHUB_DEPOT (défaut flartigue64/histoiresetbijoux),
 * GITHUB_WORKFLOW (défaut pages.yml), GITHUB_BRANCHE (défaut main).
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DEPOT = Deno.env.get("GITHUB_DEPOT") ?? "flartigue64/histoiresetbijoux";
const WORKFLOW = Deno.env.get("GITHUB_WORKFLOW") ?? "pages.yml";
const BRANCHE = Deno.env.get("GITHUB_BRANCHE") ?? "main";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function github(chemin: string, init: RequestInit = {}) {
  return fetch(`https://api.github.com/repos/${DEPOT}/actions/workflows/${WORKFLOW}${chemin}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${Deno.env.get("GITHUB_TOKEN_PUBLICATION")}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "publier-site",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    signal: AbortSignal.timeout(15000),
  });
}

/** Message clair pour l'admin selon la réponse de GitHub */
function messageErreur(status: number) {
  if (status === 401) return "La clé GitHub est expirée ou invalide : créez-en une nouvelle (voir le README).";
  if (status === 403) return "La clé GitHub n'a pas le droit de lancer la publication (permission « Actions : Read and write »).";
  if (status === 404) return "Publication introuvable sur GitHub (dépôt ou workflow « Publier le site »).";
  return `GitHub a répondu ${status}, réessayez dans quelques minutes.`;
}

async function noterErreur(message: string | null) {
  await supabase.from("publication_site").update(
    message ? { derniere_erreur: message, derniere_erreur_le: new Date().toISOString() } : { derniere_erreur: null, derniere_erreur_le: null },
  ).eq("id", 1);
}

async function estAutorise(req: Request) {
  const secret = req.headers.get("x-notification-secret");
  if (secret) {
    const { data } = await supabase.rpc("verifier_secret_newsletter", { p_secret: secret });
    return data === true;
  }
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jeton) return false;
  const { data: auth } = await supabase.auth.getUser(jeton);
  const userId = auth?.user?.id;
  if (!userId) return false;
  const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", userId).maybeSingle();
  return !!admin;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);
  if (!(await estAutorise(req))) return json({ erreur: "Accès refusé" }, 403);

  let action: unknown;
  try {
    ({ action } = await req.json());
  } catch {
    return json({ erreur: "Requête invalide" }, 400);
  }
  if (!Deno.env.get("GITHUB_TOKEN_PUBLICATION")) {
    return json({ erreur: "Publication non configurée : secret GITHUB_TOKEN_PUBLICATION manquant." }, 500);
  }

  try {
    if (action === "publier") {
      const debut = new Date().toISOString();
      const rep = await github("/dispatches", { method: "POST", body: JSON.stringify({ ref: BRANCHE }) });
      if (rep.status !== 204) {
        const message = messageErreur(rep.status);
        console.error("publier-site :", rep.status, await rep.text());
        await noterErreur(message);
        return json({ erreur: message }, 502);
      }
      await supabase.from("publication_site")
        .update({ derniere_demande: debut, derniere_erreur: null, derniere_erreur_le: null })
        .eq("id", 1);
      return json({ lance: true });
    }

    if (action === "etat") {
      const [rep, { data: suivi }] = await Promise.all([
        github(`/runs?branch=${encodeURIComponent(BRANCHE)}&per_page=1`),
        supabase.from("publication_site").select("derniere_modif, derniere_demande, derniere_erreur").eq("id", 1).single(),
      ]);
      if (!rep.ok) {
        console.error("publier-site :", rep.status, await rep.text());
        return json({ erreur: messageErreur(rep.status), suivi }, 502);
      }
      const run = (await rep.json()).workflow_runs?.[0];
      return json({
        suivi,
        publication: run
          ? { statut: run.status, resultat: run.conclusion, debut: run.run_started_at ?? run.created_at, fin: run.updated_at, lien: run.html_url }
          : null,
      });
    }

    return json({ erreur: "Action inconnue" }, 400);
  } catch (e) {
    console.error("publier-site :", e);
    if (action === "publier") await noterErreur("GitHub ne répond pas, nouvel essai automatique dans une heure.");
    return json({ erreur: "GitHub ne répond pas, réessayez dans quelques minutes." }, 502);
  }
});
