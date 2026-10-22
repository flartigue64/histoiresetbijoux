/**
 * produit-detail.js
 * Utilisé uniquement par produit.html.
 * Lit l'id du produit dans l'URL (?id=collier-aurore) et remplit la page
 * une fois que le catalogue a été chargé depuis Supabase.
 */

quandPret(() => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const produit = trouverProduit(id) || PRODUITS[0];

  if (!produit) return; // catalogue vide (ex: erreur réseau) : on n'affiche rien plutôt que de planter

  document.title = `${produit.nom} — Judit création`;

  document.getElementById("fil-ariane-nom").textContent = produit.nom;
  const photoContainer = document.getElementById("produit-photo");
  if (produit.image_url) {
    photoContainer.innerHTML = `<img src="${produit.image_url}" alt="${produit.nom}" style="width:100%; height:100%; object-fit:cover; border-radius:8px;">`;
  } else {
    photoContainer.innerHTML = `<span>${produit.nom}</span>`;
  }
  document.getElementById("produit-categorie").textContent =
    produit.categorie === "bijoux" ? "Bijoux" : "Couronnes de fleurs";
  document.getElementById("produit-nom").textContent = produit.nom;
  document.getElementById("produit-prix").textContent = formaterPrix(produit.prix);
  document.getElementById("produit-description").textContent = produit.description;

  const listeDetails = document.getElementById("produit-details");
  listeDetails.innerHTML = Object.entries(produit.details || {})
    .map(([cle, valeur]) => `<dt>${cle}</dt><dd>${valeur}</dd>`)
    .join("");

  const boutonAjout = document.getElementById("add-to-cart-detail");
  boutonAjout.dataset.addToCart = produit.slug;

  // Quantité
  const qtyInput = document.getElementById("qty-input");
  document.getElementById("qty-moins").addEventListener("click", () => {
    qtyInput.value = Math.max(1, parseInt(qtyInput.value, 10) - 1);
  });
  document.getElementById("qty-plus").addEventListener("click", () => {
    qtyInput.value = parseInt(qtyInput.value, 10) + 1;
  });

  // Produits liés : même catégorie, hors produit courant
  const lies = PRODUITS.filter((p) => p.categorie === produit.categorie && p.id !== produit.id).slice(0, 4);
  const grilleLies = document.getElementById("related-grid");
  if (grilleLies) afficherProduits(grilleLies, lies);
});