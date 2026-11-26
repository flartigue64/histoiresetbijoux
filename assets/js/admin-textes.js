/**
 * admin-textes.js — éditeur des textes du site (carte « Textes du site » de l'admin).
 * Lit chaque page du site, liste ses textes (même découpage que textes.js), et enregistre
 * les modifications dans la table textes_site. Un texte remis à l'identique de l'original
 * est supprimé de la table : la page reprend alors le texte écrit dans le code.
 */
(function () {
  const PAGES = [
    ["index.html", "Accueil"], ["boutique.html", "Boutique"], ["produit.html", "Fiche produit"],
    ["atelier.html", "L'atelier"], ["contact.html", "Contact"], ["panier.html", "Panier"],
    ["avis.html", "Laisser un avis"], ["cgv.html", "CGV"], ["mentions-legales.html", "Mentions légales"],
    ["desinscription.html", "Désinscription newsletter"], ["404.html", "Page introuvable"],
  ];
  const COMMUN = "commun";

  const carte = document.getElementById("textes-site");
  if (!carte || !window.TextesSite) return;
  const btnOuvrir = document.getElementById("btn-textes-ouvrir");
  const zone = document.getElementById("textes-zone");
  const liste = document.getElementById("textes-liste");
  const filtrePage = document.getElementById("textes-page");
  const recherche = document.getElementById("textes-recherche");
  const btnEnregistrer = document.getElementById("btn-textes-enregistrer");
  const etat = document.getElementById("textes-etat");

  let entrees = []; // { cle, libelle, original, groupe, pages, valeur (actuelle), champ }
  let enregistres = {}; // cle -> valeur en base
  const modifies = new Set();

  async function lirePage(fichier) {
    const rep = await fetch(fichier, { cache: "no-store" });
    if (!rep.ok) throw new Error(`${fichier} : ${rep.status}`);
    const doc = new DOMParser().parseFromString(await rep.text(), "text/html");
    return TextesSite.extraireTextes(doc);
  }

  async function charger() {
    btnOuvrir.disabled = true;
    etat.textContent = "Lecture des pages du site...";
    try {
      const [pages, { data, error }] = await Promise.all([
        Promise.all(PAGES.map(([f]) => lirePage(f).catch(() => []))),
        supabaseClient.from("textes_site").select("cle, valeur, original"),
      ]);
      if (error) throw error;
      enregistres = {};
      for (const l of data || []) enregistres[l.cle] = l.valeur;

      // Regroupe : un texte présent sur 3 pages ou plus (menu, pied de page) va dans « Commun »
      const parCle = new Map();
      pages.forEach((textes, i) => {
        for (const t of textes) {
          let e = parCle.get(t.cle);
          if (!e) { e = { cle: t.cle, libelle: t.libelle, original: t.original, pages: [] }; parCle.set(t.cle, e); }
          if (!e.pages.includes(PAGES[i][0])) e.pages.push(PAGES[i][0]);
        }
      });
      entrees = [...parCle.values()].map((e) => ({
        ...e,
        groupe: e.pages.length >= 3 ? COMMUN : e.pages[0],
        valeur: enregistres[e.cle] ?? e.original,
      }));
      const orphelins = Object.keys(enregistres).filter((c) => !parCle.has(c));

      filtrePage.innerHTML = "";
      const options = [["", "Toutes les pages"], [COMMUN, "Menu et pied de page (toutes les pages)"], ...PAGES];
      for (const [v, nom] of options) filtrePage.add(new Option(nom, v));
      zone.hidden = false;
      btnOuvrir.hidden = true;
      afficher();
      const nb = Object.keys(enregistres).length - orphelins.length;
      etat.textContent = `${entrees.length} textes sur ${PAGES.length} pages, dont ${nb} modifié${nb > 1 ? "s" : ""}.` +
        (orphelins.length ? ` ${orphelins.length} ancienne${orphelins.length > 1 ? "s" : ""} modification${orphelins.length > 1 ? "s" : ""} ne correspond${orphelins.length > 1 ? "ent" : ""} plus à aucun texte (le texte d'origine a changé dans le code).` : "");
    } catch (e) {
      console.error(e);
      etat.textContent = "Impossible de lire les textes du site. Vérifiez la connexion et réessayez.";
      btnOuvrir.disabled = false;
    }
  }

  function nomGroupe(g) {
    if (g === COMMUN) return "Menu et pied de page (toutes les pages)";
    return (PAGES.find(([f]) => f === g) || [g, g])[1];
  }

  function afficher() {
    const page = filtrePage.value;
    const mot = recherche.value.trim().toLowerCase();
    liste.innerHTML = "";
    const ordre = [COMMUN, ...PAGES.map(([f]) => f)];
    let total = 0;
    for (const g of ordre) {
      if (page && page !== g) continue;
      const items = entrees.filter((e) => e.groupe === g && (!mot || e.valeur.toLowerCase().includes(mot) || e.original.toLowerCase().includes(mot)));
      if (!items.length) continue;
      total += items.length;
      const bloc = document.createElement("details");
      bloc.className = "textes-groupe";
      bloc.open = Boolean(page || mot);
      const titre = document.createElement("summary");
      const nbModif = items.filter((e) => e.valeur !== e.original).length;
      titre.textContent = `${nomGroupe(g)} · ${items.length} texte${items.length > 1 ? "s" : ""}${nbModif ? ` · ${nbModif} modifié${nbModif > 1 ? "s" : ""}` : ""}`;
      bloc.appendChild(titre);
      for (const e of items) bloc.appendChild(ligne(e));
      liste.appendChild(bloc);
    }
    if (!total) liste.textContent = "Aucun texte ne correspond à cette recherche.";
  }

  function ligne(e) {
    const div = document.createElement("div");
    div.className = "texte-ligne" + (e.valeur !== e.original ? " texte-modifie" : "");
    const id = `texte-${e.cle}`;
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = e.libelle;
    const champ = document.createElement("textarea");
    champ.id = id;
    champ.maxLength = 5000;
    champ.value = e.valeur;
    champ.rows = Math.min(8, Math.max(1, Math.ceil(e.valeur.length / 70)));
    const aide = document.createElement("div");
    aide.className = "texte-aide";
    const majAide = () => {
      aide.innerHTML = "";
      if (champ.value === e.original) return;
      const o = document.createElement("span");
      o.textContent = `Texte d'origine : « ${e.original} » `;
      const retablir = document.createElement("button");
      retablir.type = "button";
      retablir.className = "lien-bouton";
      retablir.textContent = "Rétablir";
      retablir.addEventListener("click", () => { champ.value = e.original; champ.dispatchEvent(new Event("input")); });
      aide.append(o, retablir);
    };
    champ.addEventListener("input", () => {
      e.valeur = champ.value;
      const enBase = enregistres[e.cle] ?? e.original;
      if (champ.value !== enBase) modifies.add(e.cle); else modifies.delete(e.cle);
      div.classList.toggle("texte-modifie", champ.value !== e.original);
      majAide();
      majBouton();
    });
    majAide();
    div.append(label, champ, aide);
    return div;
  }

  function majBouton() {
    btnEnregistrer.disabled = modifies.size === 0;
    btnEnregistrer.textContent = modifies.size ? `Enregistrer ${modifies.size} modification${modifies.size > 1 ? "s" : ""}` : "Aucune modification";
  }

  async function enregistrer() {
    const aEcrire = [];
    const aSupprimer = [];
    for (const c of modifies) {
      const e = entrees.find((x) => x.cle === c);
      if (!e) continue;
      const v = e.valeur.trim();
      if (!v || v === e.original) aSupprimer.push(c);
      else aEcrire.push({ cle: c, valeur: v, original: e.original.slice(0, 5000), page: e.groupe, maj_le: new Date().toISOString() });
    }
    btnEnregistrer.disabled = true;
    try {
      if (aEcrire.length) {
        const { error } = await supabaseClient.from("textes_site").upsert(aEcrire);
        if (error) throw error;
      }
      if (aSupprimer.length) {
        const { error } = await supabaseClient.from("textes_site").delete().in("cle", aSupprimer);
        if (error) throw error;
      }
      for (const l of aEcrire) enregistres[l.cle] = l.valeur;
      for (const c of aSupprimer) delete enregistres[c];
      for (const e of entrees) if (modifies.has(e.cle) && !e.valeur.trim()) e.valeur = e.original;
      modifies.clear();
      try { localStorage.removeItem(TextesSite.CACHE); } catch (err) {}
      afficher();
      majBouton();
      etat.textContent = "Modifications enregistrées : elles sont visibles sur le site (rechargez la page pour les voir).";
    } catch (err) {
      console.error(err);
      etat.textContent = "L'enregistrement a échoué. Vérifiez que vous êtes connectée, puis réessayez.";
      majBouton();
    }
  }

  btnOuvrir.addEventListener("click", charger);
  filtrePage.addEventListener("change", afficher);
  recherche.addEventListener("input", afficher);
  btnEnregistrer.addEventListener("click", enregistrer);
  window.addEventListener("beforeunload", (ev) => { if (modifies.size) { ev.preventDefault(); ev.returnValue = ""; } });
})();
