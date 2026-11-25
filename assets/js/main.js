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
 */

const PANIER_KEY = "atelier_panier";
const QUANTITE_MAX = 99; // même limite que côté serveur (fonction creer-paiement)
const CATEGORIES = { bijoux: "Bijoux", couronnes: "Couronnes de fleurs" };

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

function ajouterAuPanier(id, quantite = 1) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  if (ligne) {
    ligne.quantite = normaliserQuantite(ligne.quantite + normaliserQuantite(quantite));
  } else {
    panier.push({ id, quantite: normaliserQuantite(quantite) });
  }
  ecrirePanier(panier);
}

function retirerDuPanier(id) {
  ecrirePanier(lirePanier().filter((l) => l.id !== id));
}

function changerQuantite(id, quantite) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  if (!ligne) return;
  ligne.quantite = normaliserQuantite(quantite);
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
function carteProduitHTML(p) {
  const nom = echapperHTML(p.nom);
  const slug = echapperHTML(p.slug);
  const image = urlImageSure(p.image_url);
  const imageHTML = image
    ? `<img src="${echapperHTML(image)}" alt="${nom}" loading="lazy" style="width:100%; height:100%; object-fit:cover;">`
    : `<div class="placeholder-photo"><span>${nom}</span></div>`;

  return `
    <article class="product-card" data-categorie="${echapperHTML(p.categorie)}">
      <a href="produit.html?id=${encodeURIComponent(p.slug)}">
        <div class="product-photo" style="overflow:hidden;">
          ${imageHTML}
          ${p.tag ? `<span class="product-tag">${echapperHTML(p.tag)}</span>` : ""}
        </div>
        <h3 class="product-name">${nom}</h3>
      </a>
      <div class="product-cat">${echapperHTML(libelleCategorie(p.categorie))}</div>
      <div class="product-price">${formaterPrix(p.prix)}</div>
      <button type="button" class="btn btn-outline product-add" data-add-to-cart="${slug}">
        Ajouter au panier
      </button>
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

  const filtres = document.querySelectorAll(".filter-btn");
  const params = new URLSearchParams(window.location.search);
  let catInitiale = params.get("categorie") || "tout";
  if (catInitiale !== "tout" && !CATEGORIES[catInitiale]) catInitiale = "tout";

  function appliquerFiltre(cat) {
    const liste = cat === "tout" ? PRODUITS : PRODUITS.filter((p) => p.categorie === cat);
    if (liste.length === 0) {
      grid.innerHTML = `<p>${PRODUITS_ERREUR ? "La boutique est momentanément indisponible, merci de réessayer plus tard." : "Aucun produit dans cette catégorie pour le moment."}</p>`;
    } else {
      afficherProduits(grid, liste);
    }
    filtres.forEach((btn) => btn.classList.toggle("active", btn.dataset.filter === cat));
  }

  filtres.forEach((btn) => {
    btn.addEventListener("click", () => {
      appliquerFiltre(btn.dataset.filter);
      const url = btn.dataset.filter === "tout" ? "boutique.html" : `boutique.html?categorie=${btn.dataset.filter}`;
      history.replaceState(null, "", url);
    });
  });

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
    ajouterAuPanier(id, quantite);

    const libelleOriginal = btn.textContent;
    btn.textContent = "Ajouté ✓";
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

    const donnees = {
      nom: document.getElementById("nom").value.trim(),
      email: document.getElementById("email").value.trim(),
      sujet: document.getElementById("sujet").value,
      message: document.getElementById("message").value.trim(),
    };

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
        erreurEl.textContent = "Le message n'a pas pu être envoyé, merci de vérifier les champs et de réessayer.";
        erreurEl.style.display = "block";
      }
      return;
    }

    if (succes) succes.style.display = "block";
    form.reset();
  });
}

/* ---------- Initialisation ---------- */
// Ce qui ne dépend pas du catalogue produit démarre dès que le DOM est prêt.
document.addEventListener("DOMContentLoaded", () => {
  initNavToggle();
  majCompteurPanier();
  initAjoutPanierGlobal();
  initContact();
});

// Ce qui affiche des produits attend que Supabase ait répondu.
quandPret(() => {
  initBoutique();
  initVedettes();
});
