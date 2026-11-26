/**
 * redirection-404.js — chargé en premier par 404.html.
 * Les fiches produits ont une page fixe (produit-<slug>.html) générée à chaque publication.
 * Pour une pièce ajoutée dans l'admin depuis la dernière publication, cette page n'existe pas
 * encore : on redirige alors vers la fiche dynamique produit.html?id=<slug>.
 */
(function () {
  var m = location.pathname.match(/\/produit-([a-z0-9]+(?:-[a-z0-9]+)*)\.html$/);
  if (m) location.replace(location.pathname.replace(/[^/]*$/, "") + "produit.html?id=" + m[1]);
})();
