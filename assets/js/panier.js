/**
 * panier.js
 * Utilisé uniquement par panier.html.
 * Construit le tableau du panier à partir de localStorage + du catalogue PRODUITS.
 *
 * Parcours de commande avec Stripe Checkout :
 *   1. Le navigateur envoie uniquement { coordonnées, [slug, quantité] } à la fonction
 *      Supabase "creer-paiement". C'est elle qui lit les vrais prix, enregistre la
 *      commande et crée la session Stripe (le navigateur n'écrit plus rien en base).
 *   2. Redirection vers la page de paiement sécurisée Stripe.
 *   3. Au retour (?paiement=ok&session_id=...), la fonction "verifier-paiement" interroge
 *      Stripe. Si le paiement est confirmé, elle renvoie (une seule fois) le récapitulatif
 *      pour l'envoi des e-mails (EmailJS), puis on vide le panier.
 */

// Livraison : REGLAGES (produits.js) vient de la table reglages_boutique, la même que celle
// lue par la fonction creer-paiement. Le montant réel est toujours calculé côté serveur.

// Code promo vérifié par le serveur : { code, pourcentage, montant, minimum } ou null.
// La remise affichée est une estimation : c'est Stripe qui calcule le montant final.
let codePromo = null;

function calculerRemise(sousTotal) {
  if (!codePromo || sousTotal <= 0) return 0;
  if (codePromo.minimum && sousTotal < codePromo.minimum) return 0;
  if (codePromo.pourcentage) return Math.round(sousTotal * codePromo.pourcentage) / 100;
  return Math.min(Number(codePromo.montant) || 0, sousTotal);
}

/* ---------- Configuration EmailJS (clés publiques : OK côté navigateur) ----------
 * Pensez à restreindre l'usage de ces clés dans le tableau de bord EmailJS :
 * Account > Security > "Allowed origins" = adresse du site uniquement.
 */
const EMAILJS_PUBLIC_KEY = "zwpdfuigCTIuggkSf";
const EMAILJS_SERVICE_ID = "service_ui36rdd";
const EMAILJS_TEMPLATE_ATELIER = "template_6sdud6j";
const EMAILJS_TEMPLATE_CLIENT = "template_6sdud6j";
const EMAIL_ATELIER = "lartiguefabien123@gmail.com";

function rendreLignePanier(ligne) {
  const produit = trouverProduit(ligne.id);
  if (!produit) return "";
  const sousTotal = produit.prix * ligne.quantite;
  const nom = echapperHTML(produit.nom);
  const id = echapperHTML(ligne.id);
  const image = urlImageSure(produit.image_url);
  const max = quantiteMax(ligne.id);
  const alerte = max === 0
    ? `<div class="cart-item-alerte">Épuisé : merci de retirer cette pièce.</div>`
    : ligne.ajustee ? `<div class="cart-item-alerte">Quantité ajustée au stock disponible (${max}).</div>` : "";
  const imageHTML = image
    ? `<img src="${echapperHTML(image)}" alt="${nom}" style="width:50px; height:50px; object-fit:cover; border-radius:6px;">`
    : `<div class="placeholder-photo"><span></span></div>`;
  return `
    <tr>
      <td>
        <div class="cart-item">
          ${imageHTML}
          <div>
            <div class="cart-item-name"><a href="${lienProduit(ligne.id)}">${nom}</a></div>
            <div class="cart-item-cat">${echapperHTML(libelleCategorie(produit.categorie))}</div>
            ${alerte}
            <button type="button" class="remove-link" data-remove="${id}" aria-label="Retirer ${nom} du panier">Retirer</button>
          </div>
        </div>
      </td>
      <td>${formaterPrix(produit.prix)}</td>
      <td>
        <div class="qty-control" data-qty-control="${id}">
          <button type="button" data-qty-moins aria-label="Diminuer la quantité">−</button>
          <input type="number" min="1" max="${Math.max(1, max)}" value="${ligne.quantite}" data-qty-input aria-label="Quantité pour ${nom}">
          <button type="button" data-qty-plus aria-label="Augmenter la quantité">+</button>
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
  const seuil = REGLAGES.livraison_offerte_des;
  const offerte = seuil !== null && sousTotal >= seuil;
  const livraison = sousTotal > 0 && !offerte ? Number(REGLAGES.livraison_frais) || 0 : 0;
  const remise = calculerRemise(sousTotal);
  return { sousTotal, livraison, remise, total: Math.max(0, sousTotal - remise) + livraison };
}

function rendrePanier() {
  majCompteurPanier();
  let panier = lirePanier();

  // On retire du panier les produits qui n'existent plus au catalogue
  // (sauf si le catalogue n'a pas pu être chargé : on ne vide pas le panier pour une panne réseau).
  if (!PRODUITS_ERREUR) {
    const lignesValides = panier.filter((l) => trouverProduit(l.id));
    if (lignesValides.length !== panier.length) {
      ecrirePanier(lignesValides);
      panier = lignesValides;
    }
  }

  // Quantités ajustées au stock restant (il a pu baisser depuis l'ajout au panier)
  let modifie = false;
  panier.forEach((l) => {
    const max = quantiteMax(l.id);
    if (max > 0 && l.quantite > max) {
      l.quantite = max;
      l.ajustee = true;
      modifie = true;
    }
  });
  if (modifie) ecrirePanier(panier.map(({ id, quantite }) => ({ id, quantite })));

  if (panier.length === 0) {
    afficherEtat("cart-empty");
    return;
  }

  // Catalogue indisponible : un message plutôt qu'un tableau vide à 0,00 € (le panier est conservé)
  if (PRODUITS_ERREUR) {
    afficherEtat("cart-indisponible");
    return;
  }

  afficherEtat("cart-full");

  const contientEpuise = panier.some((l) => quantiteMax(l.id) === 0);
  const boutonCommander = document.getElementById("btn-commander");
  const erreurPanier = document.getElementById("commande-erreur");
  if (contientEpuise) {
    boutonCommander.disabled = true;
    erreurPanier.textContent = "Une pièce de votre panier est épuisée : retirez-la pour pouvoir commander.";
    erreurPanier.dataset.type = "stock";
    erreurPanier.style.display = "block";
  } else {
    boutonCommander.disabled = false;
    if (erreurPanier.dataset.type === "stock") {
      erreurPanier.style.display = "none";
      delete erreurPanier.dataset.type;
    }
  }

  const corps = document.getElementById("cart-body");
  corps.innerHTML = panier.map(rendreLignePanier).join("");

  const { sousTotal, livraison, remise, total } = calculerTotaux(panier.filter((l) => quantiteMax(l.id) > 0));
  document.getElementById("cart-subtotal").textContent = formaterPrix(sousTotal);
  document.getElementById("cart-shipping").textContent = formaterPrix(livraison);
  afficherRemise(sousTotal, remise);
  const infoLivraison = document.getElementById("livraison-info");
  if (infoLivraison) {
    const seuil = REGLAGES.livraison_offerte_des;
    infoLivraison.textContent = livraison > 0
      ? (seuil !== null ? `Plus que ${formaterPrix(seuil - sousTotal)} d'achat pour la livraison offerte.` : "")
      : "Livraison offerte !";
  }
  const infoMainPropre = document.getElementById("info-main-propre");
  if (infoMainPropre) infoMainPropre.hidden = !REGLAGES.main_propre;
  document.getElementById("cart-total").textContent = formaterPrix(total);
}

/* Affiche une seule des zones de la page (panier, vide, vérification, succès) */
function afficherEtat(idVisible) {
  ["cart-empty", "cart-full", "cart-indisponible", "cart-verification", "cart-success"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.style.display = id === idVisible ? "block" : "none";
  });
}

/* ---------- E-mails (EmailJS) ----------
 * Le modèle EmailJS doit avoir « To Email » = {{to_email}} (sinon tout part à l'atelier),
 * « Subject » = {{titre}} et commencer par {{intro}} : un seul modèle sert aux deux e-mails.
 */
function textesEmail(destinataire, params) {
  const ref = String(params.commande_id || "").slice(0, 8).toUpperCase();
  return destinataire === "client"
    ? {
      destinataire,
      titre: `Votre commande Histoire et bijoux ${ref} est confirmée`,
      intro: `Bonjour ${params.nom}, merci pour votre commande ! Votre paiement a bien été reçu. Je prépare vos pièces avec soin et je vous préviens dès l'expédition.`,
    }
    : {
      destinataire,
      titre: `Nouvelle commande ${ref} de ${params.nom}`,
      intro: `Nouvelle commande payée par ${params.nom}.`,
    };
}

async function envoyerEmails(params) {
  if (!window.emailjs) {
    console.error("EmailJS n'est pas chargé.");
    return false;
  }
  emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
  const resultats = await Promise.allSettled([
    emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ATELIER, {
      ...params,
      ...textesEmail("atelier", params),
      to_email: EMAIL_ATELIER,
      reply_to: params.email_client,
    }),
    emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_CLIENT, {
      ...params,
      ...textesEmail("client", params),
      to_email: params.email_client,
      reply_to: EMAIL_ATELIER,
    }),
  ]);
  resultats.forEach((r) => {
    if (r.status === "rejected") console.error("Erreur e-mail :", r.reason);
  });
  return resultats.some((r) => r.status === "fulfilled");
}

/* ---------- Code promo ---------- */
function libelleCode(c) {
  return c.pourcentage ? `-${String(c.pourcentage).replace(".", ",")} %` : `-${formaterPrix(c.montant)}`;
}

function afficherRemise(sousTotal, remise) {
  const ligne = document.getElementById("ligne-remise");
  const info = document.getElementById("code-promo-message");
  if (!ligne) return;
  if (codePromo && remise > 0) {
    ligne.style.display = "";
    document.getElementById("cart-remise-libelle").textContent = `Code ${codePromo.code}`;
    document.getElementById("cart-remise").textContent = `- ${formaterPrix(remise)}`;
  } else {
    ligne.style.display = "none";
  }
  if (codePromo && info) {
    if (codePromo.minimum && sousTotal < codePromo.minimum) {
      info.style.color = "#7e5f33";
      info.textContent = `Le code ${codePromo.code} est valable dès ${formaterPrix(codePromo.minimum)} d'articles.`;
    } else {
      info.style.color = "#2e6b3f";
      info.textContent = `Code ${codePromo.code} appliqué (${libelleCode(codePromo)}).`;
    }
  }
}

async function appliquerCodePromo() {
  const champ = document.getElementById("code-promo");
  const info = document.getElementById("code-promo-message");
  const bouton = document.getElementById("btn-code-promo");
  const code = champ.value.trim().toUpperCase();
  if (!code) return;
  bouton.disabled = true;
  info.style.color = "";
  info.textContent = "Vérification du code…";
  const { data, error } = await supabaseClient.functions.invoke("creer-paiement", {
    body: { action: "verifier_code", code },
  });
  bouton.disabled = false;
  if (error || !data || !data.valide) {
    codePromo = null;
    document.getElementById("btn-retirer-code").style.display = "none";
    rendrePanier();
    info.style.color = "#b3261e";
    info.textContent = (data && data.erreur) || "Vérification du code impossible, merci de réessayer.";
    return;
  }
  codePromo = { code: data.code, pourcentage: data.pourcentage, montant: data.montant, minimum: data.minimum };
  champ.value = data.code;
  document.getElementById("btn-retirer-code").style.display = "";
  rendrePanier();
}

function retirerCodePromo() {
  codePromo = null;
  document.getElementById("code-promo").value = "";
  document.getElementById("code-promo-message").textContent = "";
  document.getElementById("btn-retirer-code").style.display = "none";
  rendrePanier();
}

/* ---------- Étape 1 : demande de paiement Stripe (la commande est créée côté serveur) ---------- */
async function passerCommande() {
  const erreurEl = document.getElementById("commande-erreur");
  const bouton = document.getElementById("btn-commander");

  erreurEl.style.display = "none";

  const nom = document.getElementById("commande-nom").value.trim();
  const email = document.getElementById("commande-email").value.trim();
  const adresse = document.getElementById("commande-adresse").value.trim();
  const cgv = document.getElementById("commande-cgv").checked;

  const afficherErreur = (message) => {
    delete erreurEl.dataset.type;
    erreurEl.textContent = message;
    erreurEl.style.display = "block";
  };

  if (!nom || !email || !adresse) {
    afficherErreur("Merci de renseigner votre nom, e-mail et adresse de livraison.");
    return;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    afficherErreur("Merci de saisir une adresse e-mail valide.");
    return;
  }
  if (adresse.length < 5) {
    afficherErreur("Merci de saisir votre adresse de livraison complète.");
    return;
  }
  if (!cgv) {
    afficherErreur("Merci d'accepter les conditions générales de vente pour continuer.");
    return;
  }

  const panier = lirePanier().filter((l) => trouverProduit(l.id) && quantiteMax(l.id) > 0);
  if (panier.length === 0) return;

  const libelleOriginal = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = "Redirection vers le paiement...";

  const { data, error } = await supabaseClient.functions.invoke("creer-paiement", {
    body: {
      nom,
      email,
      adresse,
      cgv: true,
      // Le code n'est envoyé que si le minimum d'achat est atteint (sinon champ sur la page Stripe)
      code_promo: codePromo && calculerTotaux(panier).remise > 0 ? codePromo.code : "",
      articles: panier.map((l) => ({ slug: l.id, quantite: l.quantite })),
    },
  });

  if (error || !data || !data.url) {
    console.error("Erreur de création du paiement :", error, data);
    let message = "Le paiement n'a pas pu démarrer, merci de réessayer.";
    try {
      const detail = error && error.context ? await error.context.json() : null;
      if (detail && detail.erreur) message = detail.erreur;
    } catch (e) {}
    afficherErreur(message);
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
    return;
  }

  // Sécurité : on ne redirige que vers Stripe (checkout.stripe.com)
  let destination;
  try {
    destination = new URL(data.url);
  } catch (e) {}
  if (!destination || destination.protocol !== "https:" || !/(^|\.)stripe\.com$/.test(destination.hostname)) {
    afficherErreur("Le paiement n'a pas pu démarrer, merci de réessayer.");
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
    return;
  }

  window.location.href = destination.href;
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

  // L'e-mail est annoncé seulement s'il est vraiment parti (email_ok absent = ancienne
  // version du serveur : on garde l'ancien comportement).
  let emailOk = data.email_ok !== false;

  // Les e-mails ne sont envoyés qu'une fois : le serveur ne renvoie le récapitulatif qu'au premier passage.
  if (data.envoyer_emails && data.commande) {
    const c = data.commande;
    const articles = (data.lignes || [])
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
      livraison: formaterPrix(Number(c.livraison)) + (c.mode_livraison ? ` (${c.mode_livraison})` : ""),
      remise: Number(c.remise) > 0 ? `- ${formaterPrix(Number(c.remise))}` : "",
      total: formaterPrix(Number(c.total)),
      prefixe_test: "",
    });
    if (!emailOk) console.warn("Paiement confirmé, mais l'e-mail de confirmation n'a pas pu être envoyé.");
  }

  // Paiement confirmé : on vide le panier et on affiche le succès
  ecrirePanier([]);
  document.getElementById("succes-email").hidden = !emailOk;
  document.getElementById("succes-email-retard").hidden = emailOk;
  afficherEtat("cart-success");
  // On retire le session_id de l'adresse (historique, partage de lien)
  history.replaceState(null, "", "panier.html");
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
  document.getElementById("btn-code-promo")?.addEventListener("click", appliquerCodePromo);
  document.getElementById("btn-retirer-code")?.addEventListener("click", retirerCodePromo);
  document.getElementById("code-promo")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      appliquerCodePromo();
    }
  });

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
      const actuelle = parseInt(input.value, 10) || 1;
      if (e.target.closest("[data-qty-plus]")) {
        changerQuantite(id, actuelle + 1);
        rendrePanier();
      } else if (e.target.closest("[data-qty-moins]")) {
        changerQuantite(id, actuelle - 1);
        rendrePanier();
      }
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.matches("[data-qty-input]")) {
      const id = e.target.closest("[data-qty-control]").dataset.qtyControl;
      changerQuantite(id, e.target.value);
      rendrePanier();
    }
  });
});
