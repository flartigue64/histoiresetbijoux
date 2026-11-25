/**
 * accueil.js
 * Utilisé uniquement par index.html (à charger APRÈS produits.js et main.js).
 * Affiche en illustration les produits marqués "favori" (étoile) dans l'admin :
 *  - #visuel-bijoux     : le bijou favori
 *  - #visuel-couronnes  : la couronne favorite
 *  - #visuel-hero       : montage des deux, coupé en diagonale
 * S'il n'y a pas de favori, on prend le premier produit de la catégorie qui a une photo.
 * S'il n'y a aucune photo, le visuel d'origine (placeholder) reste en place.
 */

function produitIllustration(categorie) {
  const avecPhoto = PRODUITS.filter((p) => p.categorie === categorie && urlImageSure(p.image_url));
  return avecPhoto.find((p) => p.favori) || avecPhoto[0] || null;
}

function creerImage(produit, clipPath) {
  const img = document.createElement("img");
  img.src = urlImageSure(produit.image_url);
  img.alt = produit.nom;
  img.style.cssText =
    "position:absolute; inset:0; width:100%; height:100%; object-fit:cover;" +
    (clipPath ? ` clip-path:${clipPath};` : "");
  return img;
}

function preparerConteneur(el) {
  el.style.position = "relative";
  el.style.overflow = "hidden";
  el.textContent = "";
}

function remplirVisuelSimple(el, produit) {
  if (!el || !produit) return;
  preparerConteneur(el);
  el.appendChild(creerImage(produit));
}

function remplirVisuelMontage(el, bijou, couronne) {
  if (!el) return;
  if (!bijou && !couronne) return;
  if (!bijou || !couronne) {
    remplirVisuelSimple(el, bijou || couronne);
    return;
  }
  preparerConteneur(el);
  el.appendChild(creerImage(bijou, "polygon(0 0, 100% 0, 0 100%)"));
  el.appendChild(creerImage(couronne, "polygon(100% 0, 100% 100%, 0 100%)"));
  const trait = document.createElement("div");
  trait.setAttribute("aria-hidden", "true");
  trait.style.cssText =
    "position:absolute; inset:0; pointer-events:none; background:linear-gradient(to bottom right, transparent calc(50% - 1.5px), #fff calc(50% - 1.5px), #fff calc(50% + 1.5px), transparent calc(50% + 1.5px));";
  el.appendChild(trait);
}

quandPret(() => {
  const bijou = produitIllustration("bijoux");
  const couronne = produitIllustration("couronnes");

  remplirVisuelSimple(document.getElementById("visuel-bijoux"), bijou);
  remplirVisuelSimple(document.getElementById("visuel-couronnes"), couronne);
  remplirVisuelMontage(document.getElementById("visuel-hero"), bijou, couronne);
});
