/**
 * main.js
 * Chargé sur TOUTES les pages. Gère :
 *  - le menu mobile
 *  - le panier (stocké en localStorage, donc uniquement dans le navigateur du client)
 *  - le rendu générique d'une carte produit
 *  - l'affichage de la grille boutique + ses filtres
 *  - l'affichage des produits "vedettes" sur la page d'accueil
 *  - le formulaire de contact, désormais enregistré dans Supabase
 *  - le formulaire newsletter (toujours en mode démonstration)
 */

const PANIER_KEY = "atelier_panier";

/* ---------- Menu mobile ---------- */
function initNavToggle() {
  const toggle = document.querySelector(".nav-toggle");
  const links = document.querySelector(".nav-links");
  if (!toggle || !links) return;
  toggle.addEventListener("click", () => {
    links.classList.toggle("open");
  });
}

/* ---------- Panier : lecture / écriture ---------- */
function lirePanier() {
  try {
    return JSON.parse(localStorage.getItem(PANIER_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function ecrirePanier(panier) {
  localStorage.setItem(PANIER_KEY, JSON.stringify(panier));
  majCompteurPanier();
}

function ajouterAuPanier(id, quantite = 1) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  if (ligne) {
    ligne.quantite += quantite;
  } else {
    panier.push({ id, quantite });
  }
  ecrirePanier(panier);
}

function retirerDuPanier(id) {
  const panier = lirePanier().filter((l) => l.id !== id);
  ecrirePanier(panier);
}

function changerQuantite(id, quantite) {
  const panier = lirePanier();
  const ligne = panier.find((l) => l.id === id);
  if (!ligne) return;
  ligne.quantite = Math.max(1, quantite);
  ecrirePanier(panier);
}

function totalArticlesPanier() {
  return lirePanier().reduce((total, l) => total + l.quantite, 0);
}

function majCompteurPanier() {
  document.querySelectorAll(".cart-count").forEach((el) => {
    el.textContent = totalArticlesPanier();
  });
}

/* ---------- Formatage prix ---------- */
function formaterPrix(nombre) {
  return Number(nombre).toFixed(2).replace(".", ",") + " €";
}

/* ---------- Carte produit (réutilisée boutique + accueil + produits liés) ---------- */
function carteProduitHTML(p) {
  const libelleCat = p.categorie === "bijoux" ? "Bijoux" : "Couronne de fleurs";
  const imageHTML = p.image_url 
    ? `<img src="${p.image_url}" alt="${p.nom}" style="width:100%; height:100%; object-fit:cover;">` 
    : `<div class="placeholder-photo"><span>${p.nom}</span></div>`;

  return `
    <article class="product-card" data-categorie="${p.categorie}">
      <a href="produit.html?id=${p.slug}">
        <div class="product-photo" style="overflow:hidden;">
          ${imageHTML}
          ${p.tag ? `<span class="product-tag">${p.tag}</span>` : ""}
        </div>
        <h3 class="product-name">${p.nom}</h3>
      </a>
      <div class="product-cat">${libelleCat}</div>
      <div class="product-price">${formaterPrix(p.prix)}</div>
      <button class="btn btn-outline product-add" data-add-to-cart="${p.slug}">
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
  const catInitiale = params.get("categorie") || "tout";

  function appliquerFiltre(cat) {
    const liste = cat === "tout" ? PRODUITS : PRODUITS.filter((p) => p.categorie === cat);
    afficherProduits(grid, liste);
    filtres.forEach((btn) => btn.classList.toggle("active", btn.dataset.filter === cat));
  }

  filtres.forEach((btn) => {
    btn.addEventListener("click", () => appliquerFiltre(btn.dataset.filter));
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
    const qtyInput = document.getElementById("qty-input");
    const quantite = qtyInput && btn.id === "add-to-cart-detail" ? parseInt(qtyInput.value, 10) || 1 : 1;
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

/* ---------- Formulaire newsletter (démo, sans backend) ---------- */
function initNewsletter() {
  document.querySelectorAll(".newsletter-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = form.querySelector("input[type='email']");
      const message = form.querySelector(".newsletter-message");
      if (message) {
        message.textContent = `Merci, ${input.value} est bien inscrite à la newsletter.`;
        message.style.display = "block";
      }
      form.reset();
    });
  });
}

/* ---------- Formulaire de contact : enregistré dans Supabase ---------- */
function initContact() {
  const form = document.getElementById("contact-form");
  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bouton = form.querySelector("button[type='submit']");
    const libelleOriginal = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = "Envoi en cours...";

    const { error } = await supabaseClient.from("messages_contact").insert({
      nom: document.getElementById("nom").value,
      email: document.getElementById("email").value,
      sujet: document.getElementById("sujet").value,
      message: document.getElementById("message").value,
    });

    bouton.disabled = false;
    bouton.textContent = libelleOriginal;

    if (error) {
      console.error("Erreur d'envoi du message :", error);
      alert("Le message n'a pas pu être envoyé, merci de réessayer.");
      return;
    }

    document.getElementById("contact-success").style.display = "block";
    form.reset();
  });
}

/* ---------- Initialisation ---------- */
// Ce qui ne dépend pas du catalogue produit démarre dès que le DOM est prêt.
document.addEventListener("DOMContentLoaded", () => {
  initNavToggle();
  majCompteurPanier();
  initAjoutPanierGlobal();
  initNewsletter();
  initContact();
});

// Ce qui affiche des produits attend que Supabase ait répondu.
quandPret(() => {
  initBoutique();
  initVedettes();
});