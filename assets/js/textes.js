/**
 * textes.js — textes du site modifiables depuis l'admin.
 *
 * Chaque morceau de texte visible des pages (titres, paragraphes, liens, boutons, pied de page,
 * titre de l'onglet, description Google, textes d'aide des champs) reçoit une clé calculée à
 * partir du texte d'origine écrit dans le code HTML. Si l'admin a enregistré un autre texte pour
 * cette clé (table textes_site), il remplace l'original au chargement de la page.
 *
 *  - Seul le TEXTE change : les liens, boutons, champs et la mise en page restent intacts.
 *  - Un même texte présent sur plusieurs pages (menu, pied de page) se modifie une seule fois.
 *  - Si le texte d'origine est un jour changé dans le code, sa clé change : l'ancienne
 *    modification ne s'applique plus (rien ne casse, l'admin la signale comme orpheline).
 *  - Les textes déjà connus sont gardés dans le navigateur pour s'afficher sans clignotement.
 *
 * À charger juste après produits.js (client Supabase), avant les autres scripts.
 * Dans admin.html : attribut data-sans-application (on n'y remplace rien, on fournit
 * seulement extraireTextes() à l'éditeur).
 */
(function () {
  const CACHE = "textes_site_v1";
  const EXCLURE = "script, style, noscript, template, svg, select, textarea, [data-texte-fixe], [aria-live], [role='status'], [role='alert'], [id^='produit-'], #fil-ariane-nom, .product-grid";
  const SANS_LETTRE = /^[\s\d.,:;!?€%+\-–—·×*()\/|#&©®"'«»…]*$/;

  /** Clé courte et stable (cyrb53) à partir du type d'élément et du texte d'origine. */
  function cle(type, texte) {
    const s = type + "|" + texte;
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const normaliser = (t) => String(t || "").replace(/\s+/g, " ").trim();

  const LIBELLES = {
    TITLE: "Titre de l'onglet", DESCRIPTION: "Description pour Google", PLACEHOLDER: "Texte d'aide d'un champ",
    H1: "Titre principal", H2: "Titre", H3: "Sous-titre", H4: "Sous-titre", H5: "Sous-titre", H6: "Sous-titre",
    A: "Lien", BUTTON: "Bouton", LABEL: "Libellé", LI: "Élément de liste", OPTION: "Choix d'une liste",
    TH: "En-tête de tableau", TD: "Case de tableau", SUMMARY: "Titre dépliable", STRONG: "Texte en gras",
    EM: "Texte en italique", SMALL: "Petit texte", P: "Paragraphe",
  };

  /**
   * Liste les textes modifiables d'un document, dans l'ordre de la page.
   * Renvoie [{ cle, type, libelle, original, appliquer(valeur) }].
   */
  function extraireTextes(doc) {
    const resultats = [];
    const ajouter = (type, original, libelle, appliquer) => {
      if (!original || SANS_LETTRE.test(original)) return;
      resultats.push({ cle: cle(type, original), type, libelle, original, appliquer });
    };

    const titre = doc.querySelector("title");
    if (titre) {
      const o = normaliser(titre.textContent);
      ajouter("TITLE", o, LIBELLES.TITLE, (v) => { titre.textContent = v ?? o; });
    }
    const desc = doc.querySelector('meta[name="description"]');
    if (desc) {
      const o = normaliser(desc.getAttribute("content"));
      ajouter("DESCRIPTION", o, LIBELLES.DESCRIPTION, (v) => { desc.setAttribute("content", v ?? o); });
    }
    if (!doc.body) return resultats;

    const parcours = doc.createTreeWalker(doc.body, 1 | 4, {
      acceptNode(n) {
        if (n.nodeType === 1) return n.matches(EXCLURE) ? 2 : 1; // 2 = ignorer l'élément et son contenu, 1 = le garder et descendre
        return 1;
      },
    });
    for (let n = parcours.nextNode(); n; n = parcours.nextNode()) {
      if (n.nodeType === 1) {
        if (n.matches("input[placeholder]")) {
          const o = normaliser(n.getAttribute("placeholder"));
          const champ = n;
          ajouter("PLACEHOLDER", o, LIBELLES.PLACEHOLDER, (v) => { champ.setAttribute("placeholder", v ?? o); });
        }
        continue;
      }
      const brut = n.nodeValue;
      const o = normaliser(brut);
      if (!o) continue;
      const parent = n.parentElement;
      const type = parent.tagName;
      const bloc = parent.closest("p, li, h1, h2, h3, h4, h5, h6, td, th, label, button, summary, a, option") || parent;
      const libelle = LIBELLES[bloc.tagName] || LIBELLES[type] || "Texte";
      const avant = brut.match(/^\s*/)[0];
      const apres = brut.match(/\s*$/)[0];
      const noeud = n;
      const aCompleter = parent.classList.contains("a-completer") ? parent : null;
      ajouter(type, o, libelle, (v) => {
        noeud.nodeValue = v === null || v === undefined ? brut : avant + v + apres;
        if (aCompleter) aCompleter.classList.toggle("a-completer", v === null || v === undefined);
      });
    }
    return resultats;
  }

  window.TextesSite = { extraireTextes, cle, CACHE };

  const script = document.currentScript;
  if (script && script.hasAttribute("data-sans-application")) return;

  const textes = extraireTextes(document);
  if (!textes.length) return;

  function appliquer(valeurs) {
    for (const t of textes) {
      const v = valeurs[t.cle];
      t.appliquer(typeof v === "string" && v.trim() ? v : null);
    }
  }

  // 1) Tout de suite, avec les textes gardés en mémoire (pas de clignotement)
  let memoire = {};
  try { memoire = JSON.parse(localStorage.getItem(CACHE) || "{}") || {}; } catch (e) { memoire = {}; }
  if (Object.keys(memoire).length) appliquer(memoire);

  // 2) Puis la version à jour depuis la base
  if (typeof supabaseClient === "undefined") return;
  supabaseClient.from("textes_site").select("cle, valeur").then(({ data, error }) => {
    if (error || !Array.isArray(data)) return;
    const valeurs = {};
    for (const l of data) valeurs[l.cle] = l.valeur;
    appliquer(valeurs);
    try { localStorage.setItem(CACHE, JSON.stringify(valeurs)); } catch (e) {}
  });
})();
