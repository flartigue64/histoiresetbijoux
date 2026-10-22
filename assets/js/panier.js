/**
 * panier.js
 * Utilisé uniquement par panier.html.
 * Construit le tableau du panier à partir de localStorage + du catalogue PRODUITS,
 * enregistre la commande dans Supabase puis envoie les e-mails via EmailJS
 * (un pour l'atelier, un de confirmation pour la cliente).
 * Pas de paiement pour l'instant (démo).
 */

const FRAIS_LIVRAISON = 4.9;

/* ---------- Configuration EmailJS (clés publiques : OK côté navigateur) ---------- */
const EMAILJS_PUBLIC_KEY = "zwpdfuigCTIuggkSf";
const EMAILJS_SERVICE_ID = "service_ui36rdd";
const EMAILJS_TEMPLATE_ATELIER = "template_6sdud6j";
const EMAILJS_TEMPLATE_CLIENT = "template_6sdud6j";
const EMAIL_ATELIER = "lartiguefabien123@gmail.com";

function rendreLignePanier(ligne) {
  const produit = trouverProduit(ligne.id);
  if (!produit) return "";
  const sousTotal = produit.prix * ligne.quantite;
  const imageHTML = produit.image_url
    ? `<img src="${produit.image_url}" alt="${produit.nom}" style="width:50px; height:50px; object-fit:cover; border-radius:6px;">`
    : `<div class="placeholder-photo"><span></span></div>`;
  return `
    <tr>
      <td>
        <div class="cart-item">
          ${imageHTML}
          <div>
            <div class="cart-item-name">${produit.nom}</div>
            <div class="cart-item-cat">${produit.categorie === "bijoux" ? "Bijoux" : "Couronne de fleurs"}</div>
            <button class="remove-link" data-remove="${ligne.id}">Retirer</button>
          </div>
        </div>
      </td>
      <td>${formaterPrix(produit.prix)}</td>
      <td>
        <div class="qty-control" data-qty-control="${ligne.id}">
          <button type="button" data-qty-moins>−</button>
          <input type="number" min="1" value="${ligne.quantite}" data-qty-input>
          <button type="button" data-qty-plus>+</button>
        </div>
      </td>
      <td>${formaterPrix(sousTotal)}</td>
    </tr>
  `;
}

function calculerTotaux(panier) {
  const sousTotal = panier.reduce((total, l) => {
    const p = trouverProduit(l.id);
    return p ? total + p.prix * l.quantite : total;
  }, 0);
  const livraison = sousTotal > 0 ? FRAIS_LIVRAISON : 0;
  return { sousTotal, livraison, total: sousTotal + livraison };
}

function rendrePanier() {
  majCompteurPanier();
  let panier = lirePanier();

  // Un produit vendu entre-temps a été supprimé de la base : on le retire du panier.
  const lignesValides = panier.filter((l) => trouverProduit(l.id));
  if (lignesValides.length !== panier.length) {
    ecrirePanier(lignesValides);
    panier = lignesValides;
  }

  const zoneVide = document.getElementById("cart-empty");
  const zonePleine = document.getElementById("cart-full");

  if (panier.length === 0) {
    zoneVide.style.display = "block";
    zonePleine.style.display = "none";
    return;
  }

  zoneVide.style.display = "none";
  zonePleine.style.display = "block";

  const corps = document.getElementById("cart-body");
  corps.innerHTML = panier.map(rendreLignePanier).join("");

  const { sousTotal, livraison, total } = calculerTotaux(panier);
  document.getElementById("cart-subtotal").textContent = formaterPrix(sousTotal);
  document.getElementById("cart-shipping").textContent = formaterPrix(livraison);
  document.getElementById("cart-total").textContent = formaterPrix(total);
}

/* ---------- E-mails (EmailJS) ---------- */
async function envoyerEmails(params) {
  emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
  const resultats = await Promise.allSettled([
    emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ATELIER, {
      ...params,
      to_email: EMAIL_ATELIER,
    }),
    emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_CLIENT, {
      ...params,
      to_email: params.email_client,
    }),
  ]);
  resultats.forEach((r) => {
    if (r.status === "rejected") console.error("Erreur e-mail :", r.reason);
  });
  return resultats.some((r) => r.status === "fulfilled");
}

/* ---------- Validation et enregistrement de la commande ---------- */
async function passerCommande() {
  const champNom = document.getElementById("commande-nom");
  const champEmail = document.getElementById("commande-email");
  const champAdresse = document.getElementById("commande-adresse");
  const erreurEl = document.getElementById("commande-erreur");
  const bouton = document.getElementById("btn-commander");

  erreurEl.style.display = "none";

  const nom = champNom.value.trim();
  const email = champEmail.value.trim();
  const adresse = champAdresse.value.trim();

  if (!nom || !email || !adresse) {
    erreurEl.textContent = "Merci de renseigner votre nom, e-mail et adresse de livraison.";
    erreurEl.style.display = "block";
    return;
  }

  const panier = lirePanier();
  if (panier.length === 0) return;

  const { sousTotal, livraison, total } = calculerTotaux(panier);
  const libelleOriginal = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = "Envoi de la commande...";

  const afficherErreur = (message) => {
    erreurEl.textContent = message;
    erreurEl.style.display = "block";
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
  };

  // On génère l'id nous-mêmes : la base interdit la lecture publique des commandes.
  const commandeId = crypto.randomUUID();

  // 1) Enregistrement de la commande
  const { error: erreurCommande } = await supabaseClient.from("commandes").insert({
    id: commandeId,
    nom_client: nom,
    email_client: email,
    adresse: adresse,
    sous_total: sousTotal,
    livraison: livraison,
    total: total,
  });

  if (erreurCommande) {
    console.error("Erreur de création de commande :", erreurCommande);
    afficherErreur("Une erreur est survenue, merci de réessayer.");
    return;
  }

  const lignes = panier.map((l) => {
    const p = trouverProduit(l.id);
    return {
      commande_id: commandeId,
      produit_id: l.id,
      nom_produit: p ? p.nom : l.id,
      quantite: l.quantite,
      prix_unitaire: p ? p.prix : 0,
    };
  });

  const { error: erreurLignes } = await supabaseClient.from("commande_lignes").insert(lignes);
  if (erreurLignes) {
    console.error("Erreur d'enregistrement du détail de la commande :", erreurLignes);
    afficherErreur("Une erreur est survenue, merci de réessayer.");
    return;
  }

  // 2) E-mails (texte des articles identique à l'ancien webhook)
  const articles = lignes
    .map((l) =>
      `- ${l.nom_produit} × ${l.quantite} (${formaterPrix(l.prix_unitaire)} l'unité) = ${formaterPrix(l.prix_unitaire * l.quantite)}`
    )
    .join("\n");

  const emailOk = await envoyerEmails({
    commande_id: commandeId,
    nom: nom,
    email_client: email,
    adresse: adresse,
    articles: articles,
    sous_total: formaterPrix(sousTotal),
    livraison: formaterPrix(livraison),
    total: formaterPrix(total),
    prefixe_test: "",
  });

  // 3) Succès : la commande est enregistrée, on vide le panier
  ecrirePanier([]);
  majCompteurPanier();
  document.getElementById("cart-full").style.display = "none";
  document.getElementById("cart-empty").style.display = "none";
  document.getElementById("cart-success").style.display = "block";

  if (!emailOk) {
    console.warn("Commande enregistrée, mais aucun e-mail n'a pu être envoyé.");
  }
}

quandPret(() => {
  rendrePanier();

  document.getElementById("btn-commander")?.addEventListener("click", passerCommande);

  document.addEventListener("click", (e) => {
    const btnRetirer = e.target.closest("[data-remove]");
    if (btnRetirer) {
      retirerDuPanier(btnRetirer.dataset.remove);
      rendrePanier();
      return;
    }
    const controle = e.target.closest("[data-qty-control]");
    if (controle) {
      const id = controle.dataset.qtyControl;
      const input = controle.querySelector("[data-qty-input]");
      if (e.target.matches("[data-qty-plus]")) {
        changerQuantite(id, parseInt(input.value, 10) + 1);
        rendrePanier();
      } else if (e.target.matches("[data-qty-moins]")) {
        changerQuantite(id, parseInt(input.value, 10) - 1);
        rendrePanier();
      }
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.matches("[data-qty-input]")) {
      const id = e.target.closest("[data-qty-control]").dataset.qtyControl;
      changerQuantite(id, parseInt(e.target.value, 10) || 1);
      rendrePanier();
    }
  });
});