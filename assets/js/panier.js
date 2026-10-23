/**
 * panier.js
 * Utilisé uniquement par panier.html.
 * Construit le tableau du panier à partir de localStorage + du catalogue PRODUITS.
 *
 * Parcours de commande avec Stripe Checkout (mode test) :
 *   1. La commande est enregistrée dans Supabase avec le statut "en_attente".
 *   2. La fonction Supabase "creer-paiement" crée la session Stripe (montant recalculé
 *      côté serveur) et on redirige la cliente vers la page de paiement Stripe.
 *   3. Au retour (?paiement=ok&session_id=...), la fonction "verifier-paiement" interroge
 *      Stripe : seulement si le paiement est confirmé, on envoie les e-mails (EmailJS)
 *      et on vide le panier.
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

  // Les produits commandés restent dans la base. On retire seulement du panier
  // ceux qui n'existent plus au catalogue (supprimés manuellement par l'atelier).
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

/* Affiche une seule des zones de la page (panier, vide, vérification, succès) */
function afficherEtat(idVisible) {
  ["cart-empty", "cart-full", "cart-verification", "cart-success"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.style.display = id === idVisible ? "block" : "none";
  });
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

/* ---------- Étape 1 : enregistrement de la commande puis paiement Stripe ---------- */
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
  bouton.textContent = "Préparation du paiement...";

  const afficherErreur = (message) => {
    erreurEl.textContent = message;
    erreurEl.style.display = "block";
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
  };

  // On génère l'id nous-mêmes : la base interdit la lecture publique des commandes.
  const commandeId = crypto.randomUUID();

  // 1) Enregistrement de la commande (statut "en_attente", imposé côté base).
  //    Les montants sont indicatifs : le serveur les recalcule avec les vrais prix.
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

  // 2) Création de la session de paiement Stripe côté serveur
  bouton.textContent = "Redirection vers le paiement...";
  const { data, error } = await supabaseClient.functions.invoke("creer-paiement", {
    body: { commande_id: commandeId },
  });

  if (error || !data || !data.url) {
    console.error("Erreur de création du paiement :", error, data);
    afficherErreur("Le paiement n'a pas pu démarrer, merci de réessayer.");
    return;
  }

  // 3) Redirection vers la page de paiement sécurisée Stripe
  window.location.href = data.url;
}

/* ---------- Étape 2 : retour de Stripe, vérification puis e-mails ---------- */
async function terminerApresPaiement(sessionId) {
  afficherEtat("cart-verification");
  const message = document.getElementById("verification-message");
  const lienRetour = document.getElementById("verification-retour");

  const { data, error } = await supabaseClient.functions.invoke("verifier-paiement", {
    body: { session_id: sessionId },
  });

  if (error || !data || !data.paye) {
    console.error("Paiement non confirmé :", error, data);
    message.textContent =
      "Votre paiement n'a pas pu être confirmé. Si vous avez été débité(e), contactez-moi : je retrouverai votre commande.";
    lienRetour.style.display = "inline-flex";
    return;
  }

  const c = data.commande;
  const cleEmails = "emails_envoyes_" + c.id;
  let dejaEnvoyes = false;
  try {
    dejaEnvoyes = !!localStorage.getItem(cleEmails);
  } catch (e) {}

  let emailOk = true;
  if (!dejaEnvoyes) {
    const articles = data.lignes
      .map((l) => {
        const pu = Number(l.prix_unitaire);
        return `- ${l.nom_produit} × ${l.quantite} (${formaterPrix(pu)} l'unité) = ${formaterPrix(pu * l.quantite)}`;
      })
      .join("\n");

    emailOk = await envoyerEmails({
      commande_id: c.id,
      nom: c.nom_client,
      email_client: c.email_client,
      adresse: c.adresse,
      articles: articles,
      sous_total: formaterPrix(Number(c.sous_total)),
      livraison: formaterPrix(Number(c.livraison)),
      total: formaterPrix(Number(c.total)),
      prefixe_test: "",
    });

    if (emailOk) {
      try {
        localStorage.setItem(cleEmails, "1");
      } catch (e) {}
    } else {
      console.warn("Paiement confirmé, mais aucun e-mail n'a pu être envoyé.");
    }
  }

  // Paiement confirmé : on vide le panier et on affiche le succès
  ecrirePanier([]);
  majCompteurPanier();
  afficherEtat("cart-success");

  // On nettoie l'adresse, sauf si les e-mails ont échoué (un rechargement permettra de réessayer)
  if (emailOk) history.replaceState(null, "", "panier.html");
}

quandPret(() => {
  const params = new URLSearchParams(window.location.search);
  const retour = params.get("paiement");
  const sessionId = params.get("session_id");

  if (retour === "ok" && sessionId) {
    majCompteurPanier();
    terminerApresPaiement(sessionId);
  } else {
    rendrePanier();
    if (retour === "annule") {
      const erreurEl = document.getElementById("commande-erreur");
      if (erreurEl) {
        erreurEl.textContent = "Paiement annulé : votre panier est conservé, vous pouvez réessayer.";
        erreurEl.style.display = "block";
      }
      history.replaceState(null, "", "panier.html");
    }
  }

  // Retour arrière depuis Stripe : on recharge pour réactiver le bouton
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) window.location.reload();
  });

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
