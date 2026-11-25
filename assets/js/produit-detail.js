/**
 * produit-detail.js
 * Utilisé uniquement par produit.html.
 * Lit l'id du produit dans l'URL (?id=collier-aurore) et remplit la page
 * une fois que le catalogue a été chargé depuis Supabase.
 */

function afficherProduitIntrouvable() {
  document.title = "Produit introuvable — Judit création";
  document.getElementById("fil-ariane-nom").textContent = "Produit introuvable";
  document.getElementById("produit-nom").textContent = "Produit introuvable";
  document.getElementById("produit-description").textContent = PRODUITS_ERREUR
    ? "La boutique est momentanément indisponible, merci de réessayer plus tard."
    : "Cette pièce n'existe pas ou n'est plus disponible. Découvrez le reste de la collection dans la boutique.";
  document.querySelector(".qty-row")?.remove();
  document.getElementById("related-grid")?.closest("section")?.remove();
}

quandPret(() => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const produit = id ? trouverProduit(id) : undefined;

  if (!produit) {
    afficherProduitIntrouvable();
    return;
  }

  document.title = `${produit.nom} — Judit création`;

  document.getElementById("fil-ariane-nom").textContent = produit.nom;
  const photoContainer = document.getElementById("produit-photo");
  const image = urlImageSure(produit.image_url);
  photoContainer.textContent = "";
  if (image) {
    const img = document.createElement("img");
    img.src = image;
    img.alt = produit.nom;
    img.style.cssText = "width:100%; height:100%; object-fit:cover; border-radius:8px;";
    photoContainer.appendChild(img);
  } else {
    const span = document.createElement("span");
    span.textContent = produit.nom;
    photoContainer.appendChild(span);
  }
  document.getElementById("produit-categorie").textContent = libelleCategorie(produit.categorie);
  document.getElementById("produit-nom").textContent = produit.nom;
  document.getElementById("produit-prix").textContent = formaterPrix(produit.prix);
  document.getElementById("produit-description").textContent = produit.description || "";

  const listeDetails = document.getElementById("produit-details");
  listeDetails.textContent = "";
  Object.entries(produit.details || {}).forEach(([cle, valeur]) => {
    const dt = document.createElement("dt");
    dt.textContent = cle;
    const dd = document.createElement("dd");
    dd.textContent = typeof valeur === "string" ? valeur : JSON.stringify(valeur);
    listeDetails.append(dt, dd);
  });

  const boutonAjout = document.getElementById("add-to-cart-detail");
  boutonAjout.dataset.addToCart = produit.slug;

  // Quantité (bornée entre 1 et QUANTITE_MAX)
  const qtyInput = document.getElementById("qty-input");
  qtyInput.max = QUANTITE_MAX;
  document.getElementById("qty-moins").addEventListener("click", () => {
    qtyInput.value = normaliserQuantite(parseInt(qtyInput.value, 10) - 1);
  });
  document.getElementById("qty-plus").addEventListener("click", () => {
    qtyInput.value = normaliserQuantite(parseInt(qtyInput.value, 10) + 1);
  });
  qtyInput.addEventListener("change", () => {
    qtyInput.value = normaliserQuantite(qtyInput.value);
  });

  // Produits liés : même catégorie, hors produit courant
  const lies = PRODUITS.filter((p) => p.categorie === produit.categorie && p.id !== produit.id).slice(0, 4);
  const grilleLies = document.getElementById("related-grid");
  if (grilleLies) {
    if (lies.length) afficherProduits(grilleLies, lies);
    else grilleLies.closest("section")?.remove();
  }
});
