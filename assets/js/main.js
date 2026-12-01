/**
 * main.js
 * Chargé sur TOUTES les pages (après produits.js). Gère :
 *  - l'échappement HTML (protection contre l'injection de code / XSS)
 *  - le menu mobile
 *  - le panier (stocké en localStorage, donc uniquement dans le navigateur du client)
 *  - le rendu générique d'une carte produit
 *  - l'affichage de la grille boutique + ses filtres
 *  - l'affichage des produits "vedettes" sur la page d'accueil
 *  - le formulaire de contact, enregistré dans Supabase
 *  - la mesure d'audience anonyme (sans cookie, sans adresse IP)
 */

const PANIER_KEY = "atelier_panier";
const QUANTITE_MAX = 99; // même limite que côté serveur (fonction creer-paiement)

/* ---------- Sécurité : échappement des données avant insertion dans le HTML ---------- */
function echapperHTML(valeur) {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** N'accepte que les URL d'images en https:// (refuse javascript:, data:, etc.) */
function urlImageSure(url) {
  if (typeof url !== "string") return "";
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.href : "";
  } catch (e) {
    return "";
  }
}

function libelleCategorie(cat) {
  return CATEGORIES[cat] || "";
}

/* ---------- Menu mobile ---------- */
function initNavToggle() {
  const toggle = document.querySelector(".nav-toggle");
  const links = document.querySelector(".nav-links");
  if (!toggle || !links) return;
  toggle.setAttribute("aria-expanded", "false");
  toggle.addEventListener("click", () => {
    const ouvert = links.classList.toggle("open");
    toggle.setAttribute("aria-expanded", ouvert ? "true" : "false");
  });
}

/* ---------- Panier : lecture / écriture ---------- */
function normaliserQuantite(q) {
  const n = parseInt(q, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, QUANTITE_MAX);
}

function lirePanier() {
  try {
    const brut = JSON.parse(localStorage.getItem(PANIER_KEY));
    if (!Array.isArray(brut)) return [];
    // On ne garde que des lignes bien formées (le localStorage peut avoir été modifié)
    const parId = new Map();
    brut.forEach((l) => {
      if (!l || typeof l.id !== "string" || !/^[a-z0-9-]{1,120}$/.test(l.id)) return;
      const q = normaliserQuantite((parId.get(l.id) || 0) + normaliserQuantite(l.quantite));
      parId.set(l.id, q);
    });
    return [...parId].map(([id, quantite]) => ({ id, quantite }));
  } catch (e) {
    return [];
  }
}

function ecrirePanier(panier) {
  try {
    localStorage.setItem(PANIER_KEY, JSON.stringify(panier));
  } catch (e) {
    console.warn("Impossible d'enregistrer le panier :", e);
  }
  majCompteurPanier();
}

/** Quantité maximale autorisée pour un produit (stock et limite de 99). */
function quantiteMax(id) {
  const p = typeof trouverProduit === "function" ? trouverProduit(id) : null;
  return Math.min(QUANTITE_MAX, p ? stockDisponible(p) : QUANTITE_MAX);
}

/** Ajoute au panier dans la limite du stock. Retourne la quantité réellement ajoutée. */
function ajouterAuPanier(id, quantite = 1) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  const max = quantiteMax(id);
  const actuelle = ligne ? ligne.quantite : 0;
  const nouvelle = Math.min(max, actuelle + normaliserQuantite(quantite));
  const ajoutee = Math.max(0, nouvelle - actuelle);
  if (ajoutee === 0) return 0;
  if (ligne) ligne.quantite = nouvelle;
  else panier.push({ id, quantite: nouvelle });
  ecrirePanier(panier);
  return ajoutee;
}

function retirerDuPanier(id) {
  ecrirePanier(lirePanier().filter((l) => l.id !== id));
}

function changerQuantite(id, quantite) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  if (!ligne) return;
  ligne.quantite = Math.max(1, Math.min(normaliserQuantite(quantite), quantiteMax(id)));
  ecrirePanier(panier);
}

function totalArticlesPanier() {
  return lirePanier().reduce((total, l) => total + l.quantite, 0);
}

function majCompteurPanier() {
  const total = totalArticlesPanier();
  document.querySelectorAll(".cart-count").forEach((el) => {
    el.textContent = total;
  });
}

/* ---------- Formatage prix ---------- */
function formaterPrix(nombre) {
  return Number(nombre).toFixed(2).replace(".", ",") + " €";
}

/* ---------- Carte produit (réutilisée boutique + accueil + produits liés) ---------- */
/**
 * Adresse d'une fiche produit : page fixe générée à la publication (mieux lue par Google),
 * ou fiche dynamique en local (les pages fixes n'existent qu'une fois le site publié).
 * Une pièce ajoutée depuis la dernière publication est redirigée par 404.html.
 */
function lienProduit(slug) {
  const local = location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  return local ? `produit.html?id=${encodeURIComponent(slug)}` : `produit-${encodeURIComponent(slug)}.html`;
}

function carteProduitHTML(p) {
  const nom = echapperHTML(p.nom);
  const slug = echapperHTML(p.slug);
  const image = urlImageSure(p.image_url);
  const imageHTML = image
    ? `<img src="${echapperHTML(image)}" alt="${nom}" loading="lazy" decoding="async" width="300" height="400" style="width:100%; height:100%; object-fit:cover;">`
    : `<div class="placeholder-photo"><span>${nom}</span></div>`;
  const stock = stockDisponible(p);
  const epuise = stock === 0;
  const badge = epuise
    ? `<span class="stock-badge epuise">Épuisé</span>`
    : stock <= 3 ? `<span class="stock-badge">Plus que ${stock}</span>` : "";

  return `
    <article class="product-card${epuise ? " epuise" : ""}" data-categorie="${echapperHTML(p.categorie)}">
      <a href="${lienProduit(p.slug)}">
        <div class="product-photo" style="overflow:hidden;">
          ${imageHTML}
          ${p.tag ? `<span class="product-tag">${echapperHTML(p.tag)}</span>` : ""}
          ${badge}
        </div>
        <h3 class="product-name">${nom}</h3>
      </a>
      <div class="product-cat">${echapperHTML(libelleCategorie(p.categorie))}</div>
      <div class="product-price">${formaterPrix(p.prix)}</div>
      ${epuise
        ? `<button type="button" class="btn btn-outline product-add" disabled>Épuisé</button>`
        : `<button type="button" class="btn btn-outline product-add" data-add-to-cart="${slug}" aria-label="Ajouter ${nom} au panier">Ajouter au panier</button>`}
    </article>
  `;
}

function afficherProduits(container, liste) {
  container.innerHTML = liste.map(carteProduitHTML).join("");
}

/* ---------- Page boutique : grille + filtres ---------- */
function initBoutique() {
  const grid = document.getElementById("product-grid");
  if (!grid) return;

  // Boutons de catégories : ceux de la base (l'admin peut en ajouter)
  const zoneFiltres = document.querySelector(".filters");
  if (zoneFiltres) {
    zoneFiltres.querySelectorAll(".filter-btn:not([data-filter='tout'])").forEach((b) => b.remove());
    // Seules les catégories qui contiennent des pièces (toutes si le catalogue n'a pas chargé)
    const utilisees = Object.entries(CATEGORIES).filter(([slug]) => !PRODUITS.length || PRODUITS.some((p) => p.categorie === slug));
    for (const [slug, nom] of utilisees) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "filter-btn";
      b.dataset.filter = slug;
      b.textContent = nom;
      zoneFiltres.appendChild(b);
    }
  }
  const filtres = document.querySelectorAll(".filter-btn");
  const params = new URLSearchParams(window.location.search);
  let catInitiale = params.get("categorie") || "tout";
  if (catInitiale !== "tout" && !CATEGORIES[catInitiale]) catInitiale = "tout";

  const champRecherche = document.getElementById("recherche");
  const champTri = document.getElementById("tri");
  const compteur = document.getElementById("shop-count");
  let catActuelle = catInitiale;
  if (champRecherche && params.get("q")) champRecherche.value = params.get("q").slice(0, 80);

  const normaliser = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

  function trier(liste, mode) {
    const copie = [...liste];
    if (mode === "prix-asc") copie.sort((a, b) => a.prix - b.prix);
    else if (mode === "prix-desc") copie.sort((a, b) => b.prix - a.prix);
    else if (mode === "nouveautes") copie.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    else copie.sort((a, b) => String(a.nom).localeCompare(String(b.nom), "fr"));
    // Les pièces épuisées passent en fin de liste
    return copie.sort((a, b) => (stockDisponible(a) === 0) - (stockDisponible(b) === 0));
  }

  function appliquerFiltre(cat) {
    catActuelle = cat;
    const mots = normaliser(champRecherche ? champRecherche.value : "").split(/\s+/).filter(Boolean);
    let liste = cat === "tout" ? PRODUITS : PRODUITS.filter((p) => p.categorie === cat);
    if (mots.length) {
      liste = liste.filter((p) => {
        const texte = normaliser([p.nom, p.description, p.tag, libelleCategorie(p.categorie)].join(" "));
        return mots.every((m) => texte.includes(m));
      });
    }
    liste = trier(liste, champTri ? champTri.value : "nom");

    if (liste.length === 0) {
      grid.innerHTML = `<p>${PRODUITS_ERREUR
        ? "La boutique est momentanément indisponible, merci de réessayer plus tard."
        : mots.length ? "Aucune pièce ne correspond à votre recherche." : "Aucun produit dans cette catégorie pour le moment."}</p>`;
    } else {
      afficherProduits(grid, liste);
    }
    if (compteur) compteur.textContent = `${liste.length} pièce${liste.length > 1 ? "s" : ""}`;
    filtres.forEach((btn) => {
      const actif = btn.dataset.filter === cat;
      btn.classList.toggle("active", actif);
      btn.setAttribute("aria-pressed", actif ? "true" : "false");
    });
  }

  filtres.forEach((btn) => {
    btn.addEventListener("click", () => {
      appliquerFiltre(btn.dataset.filter);
      const url = btn.dataset.filter === "tout" ? "boutique.html" : `boutique.html?categorie=${encodeURIComponent(btn.dataset.filter)}`;
      history.replaceState(null, "", url);
    });
  });
  let minuteur;
  champRecherche?.addEventListener("input", () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => appliquerFiltre(catActuelle), 150);
  });
  champTri?.addEventListener("change", () => appliquerFiltre(catActuelle));

  appliquerFiltre(catInitiale);
}

/* ---------- Page d'accueil : produits vedettes ---------- */
function initVedettes() {
  const grid = document.getElementById("featured-grid");
  if (!grid) return;
  const vedettes = PRODUITS.filter((p) => p.tag).slice(0, 4);
  afficherProduits(grid, vedettes.length ? vedettes : PRODUITS.slice(0, 4));
}

/* ---------- Ajout au panier depuis n'importe quel bouton [data-add-to-cart] ---------- */
function initAjoutPanierGlobal() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add-to-cart]");
    if (!btn) return;
    e.preventDefault();
    const id = btn.dataset.addToCart;
    if (!id || btn.disabled) return;
    const qtyInput = document.getElementById("qty-input");
    const quantite = qtyInput && btn.id === "add-to-cart-detail" ? normaliserQuantite(qtyInput.value) : 1;
    const ajoutee = ajouterAuPanier(id, quantite);

    const libelleOriginal = btn.textContent;
    btn.textContent = ajoutee > 0 ? "Ajouté ✓" : "Stock maximum atteint";
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = libelleOriginal;
      btn.disabled = false;
    }, 1200);
  });
}

/* ---------- Formulaire de contact : enregistré dans Supabase ---------- */
function initContact() {
  const form = document.getElementById("contact-form");
  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bouton = form.querySelector("button[type='submit']");
    const succes = document.getElementById("contact-success");
    const erreurEl = document.getElementById("contact-erreur");
    if (succes) succes.style.display = "none";
    if (erreurEl) erreurEl.style.display = "none";

    // Champ piège rempli : c'est un robot. On fait comme si tout allait bien, sans rien enregistrer.
    const piege = document.getElementById("site-web");
    if (piege && piege.value) {
      if (succes) succes.style.display = "block";
      form.reset();
      return;
    }

    const donnees = {
      nom: document.getElementById("nom").value.trim(),
      email: document.getElementById("email").value.trim(),
      sujet: document.getElementById("sujet").value,
      message: document.getElementById("message").value.trim(),
    };

    // Demande sur-mesure : les précisions sont ajoutées en tête du message
    if (donnees.sujet === "sur-mesure" && donnees.message) {
      const precisions = [
        ["Occasion", "sm-occasion"],
        ["Date de l'événement", "sm-date"],
        ["Pièces souhaitées", "sm-pieces"],
        ["Couleurs et ambiance", "sm-couleurs"],
        ["Budget indicatif", "sm-budget"],
      ]
        .map(([libelle, id]) => {
          const champ = document.getElementById(id);
          let valeur = champ ? champ.value.trim() : "";
          if (valeur && champ.type === "date") {
            valeur = new Date(`${valeur}T12:00:00`).toLocaleDateString("fr-FR", { dateStyle: "long" });
          }
          return valeur ? `${libelle} : ${valeur}` : "";
        })
        .filter(Boolean);
      if (precisions.length) donnees.message = `${precisions.join("\n")}\n\n${donnees.message}`.slice(0, 5000);
    }

    if (!donnees.nom || !donnees.email || !donnees.message) {
      if (erreurEl) {
        erreurEl.textContent = "Merci de remplir votre nom, votre e-mail et votre message.";
        erreurEl.style.display = "block";
      }
      return;
    }

    const libelleOriginal = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = "Envoi en cours...";

    const { error } = await supabaseClient.from("messages_contact").insert(donnees);

    bouton.disabled = false;
    bouton.textContent = libelleOriginal;

    if (error) {
      console.error("Erreur d'envoi du message :", error);
      if (erreurEl) {
        erreurEl.textContent = String(error.message || "").includes("Trop de messages")
          ? "Vous avez envoyé plusieurs messages en peu de temps : merci de réessayer un peu plus tard."
          : "Le message n'a pas pu être envoyé, merci de vérifier les champs et de réessayer.";
        erreurEl.style.display = "block";
      }
      return;
    }

    if (succes) succes.style.display = "block";
    form.reset();
  });
}

/* ---------- Contact : champs propres aux demandes sur-mesure ---------- */
function majChampsSurMesure() {
  const sujet = document.getElementById("sujet");
  const bloc = document.getElementById("champs-sur-mesure");
  if (!sujet || !bloc) return;
  bloc.style.display = sujet.value === "sur-mesure" ? "" : "none";
}

function initSurMesure() {
  const sujet = document.getElementById("sujet");
  if (!sujet) return;
  // Lien direct : contact.html?sujet=sur-mesure
  const demande = new URLSearchParams(location.search).get("sujet");
  if (demande && [...sujet.options].some((o) => o.value === demande)) sujet.value = demande;
  sujet.addEventListener("change", majChampsSurMesure);
  sujet.form?.addEventListener("reset", () => setTimeout(majChampsSurMesure, 0));
  majChampsSurMesure();
}

/* ---------- Newsletter (accueil) : inscription avec consentement explicite ---------- */
function initNewsletter() {
  const form = document.getElementById("newsletter-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("newsletter-email").value.trim();
    const consentement = document.getElementById("newsletter-consentement").checked;
    const message = document.getElementById("newsletter-message");
    const bouton = form.querySelector("button[type='submit']");
    const afficher = (texte, ok) => {
      message.textContent = texte;
      message.style.color = ok ? "var(--success)" : "var(--danger)";
    };
    if (email.length > 320 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      afficher("Merci de saisir une adresse e-mail valide.", false);
      return;
    }
    if (!consentement) {
      afficher("Merci de cocher la case pour confirmer votre inscription.", false);
      return;
    }
    bouton.disabled = true;
    const { error } = await supabaseClient.rpc("inscrire_newsletter", { p_email: email });
    bouton.disabled = false;
    if (error) {
      console.error("Inscription impossible :", error);
      afficher("L'inscription n'a pas pu être enregistrée, merci de réessayer.", false);
      return;
    }
    form.reset();
    afficher("Merci ! Vous recevrez les prochaines nouvelles de l'atelier.", true);
  });
}

/* ---------- Visuels et compteur alimentés par le catalogue ---------- */
function initVisuelsCatalogue() {
  // Ex. <div data-visuel-produit="couronnes"> : photo du favori de la catégorie
  document.querySelectorAll("[data-visuel-produit]").forEach((el) => {
    const cat = el.dataset.visuelProduit;
    const avecPhoto = PRODUITS.filter((p) => (!cat || p.categorie === cat) && urlImageSure(p.image_url));
    const p = avecPhoto.find((x) => x.favori) || avecPhoto[0];
    if (!p) return;
    el.textContent = "";
    el.style.position = "relative";
    const img = document.createElement("img");
    img.src = urlImageSure(p.image_url);
    img.alt = p.nom;
    img.loading = "lazy";
    img.style.cssText = "position:absolute; inset:0; width:100%; height:100%; object-fit:cover;";
    el.appendChild(img);
  });
  const nb = document.getElementById("nb-pieces");
  if (nb && PRODUITS.length) nb.textContent = `${PRODUITS.length} créations`;
}

/* ---------- Mesure d'audience anonyme ----------
 * Aucun cookie, aucune adresse IP, aucun identifiant : on enregistre seulement la page vue,
 * le produit consulté et le site d'origine (ex. "instagram.com").
 * Respecte "Do Not Track" ; désactivée sur l'admin et pour les navigateurs marqués par l'admin.
 */
const PAGES_SUIVIES = ["index", "boutique", "produit", "panier", "contact", "cgv", "mentions-legales", "avis", "404", "atelier"];

function enregistrerVisite() {
  try {
    if (navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
    if (localStorage.getItem("judit_sans_stats") === "1") return;
  } catch (e) {}
  const fichier = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
  const page = document.body.dataset.page || fichier || "index";
  if (!PAGES_SUIVIES.includes(page)) return;

  let produit = null;
  if (page === "produit") {
    const id = new URLSearchParams(location.search).get("id") || document.body.dataset.slug;
    if (id && /^[a-z0-9-]{1,120}$/.test(id)) produit = id;
  }
  let source = null;
  try {
    if (document.referrer) {
      const h = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, "");
      if (h && h !== location.hostname && /^[a-z0-9.-]{1,100}$/.test(h)) source = h;
    }
  } catch (e) {}

  supabaseClient.from("visites").insert({ page, produit, source }).then(({ error }) => {
    if (error) console.warn("Statistiques indisponibles :", error.message);
  });
}

/* ---------- Initialisation ---------- */
// Ce qui ne dépend pas du catalogue produit démarre dès que le DOM est prêt.
document.addEventListener("DOMContentLoaded", () => {
  initNavToggle();
  majCompteurPanier();
  initAjoutPanierGlobal();
  initContact();
  initSurMesure();
  initNewsletter();
  enregistrerVisite();
});

// Ce qui affiche des produits attend que Supabase ait répondu.
quandPret(() => {
  initBoutique();
  initVedettes();
  initVisuelsCatalogue();
});
