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
  const avecPhoto = PRODUITS.filter((p) => p.categorie === categorie && p.image_url);
  return avecPhoto.find((p) => p.favori) || avecPhoto[0] || null;
}

function remplirVisuelSimple(el, produit) {
  if (!el || !produit) return;
  el.style.position = "relative";
  el.style.overflow = "hidden";
  el.innerHTML = `<img src="${produit.image_url}" alt="${produit.nom}"
    style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover;">`;
}

function remplirVisuelMontage(el, bijou, couronne) {
  if (!el) return;
  if (!bijou && !couronne) return;
  if (!bijou || !couronne) {
    remplirVisuelSimple(el, bijou || couronne);
    return;
  }
  el.style.position = "relative";
  el.style.overflow = "hidden";
  el.innerHTML = `
    <img src="${bijou.image_url}" alt="${bijou.nom}"
      style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; clip-path:polygon(0 0, 100% 0, 0 100%);">
    <img src="${couronne.image_url}" alt="${couronne.nom}"
      style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; clip-path:polygon(100% 0, 100% 100%, 0 100%);">
    <div aria-hidden="true"
      style="position:absolute; inset:0; pointer-events:none; background:linear-gradient(to bottom right, transparent calc(50% - 1.5px), #fff calc(50% - 1.5px), #fff calc(50% + 1.5px), transparent calc(50% + 1.5px));"></div>
  `;
}

quandPret(() => {
  const bijou = produitIllustration("bijoux");
  const couronne = produitIllustration("couronnes");

  remplirVisuelSimple(document.getElementById("visuel-bijoux"), bijou);
  remplirVisuelSimple(document.getElementById("visuel-couronnes"), couronne);
  remplirVisuelMontage(document.getElementById("visuel-hero"), bijou, couronne);
});
