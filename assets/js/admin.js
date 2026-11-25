/**
 * admin.js
 * Utilisé uniquement par admin.html (chargé après produits.js et main.js).
 * Réservé aux comptes Supabase Auth présents dans la table "admins".
 * La vraie protection est côté base (RLS) : ce fichier ne fait qu'afficher l'interface.
 *
 * Permet d'ajouter, modifier et supprimer des produits sans toucher au code,
 * de choisir (étoile) le bijou et la couronne mis en avant sur l'accueil,
 * et de consulter les commandes et les messages de contact.
 */

const loginSection = document.getElementById("admin-login");
const panelSection = document.getElementById("admin-panel");
const loginForm = document.getElementById("login-form");
const loginErreur = document.getElementById("login-erreur");
const btnLogout = document.getElementById("btn-logout");
const produitForm = document.getElementById("produit-form");
const listeProduitsEl = document.getElementById("liste-produits");
const listeCommandesEl = document.getElementById("liste-commandes");
const listeMessagesEl = document.getElementById("liste-messages");
const detailsRows = document.getElementById("details-rows");
const btnAjouterDetail = document.getElementById("btn-ajouter-detail");
const formTitre = document.getElementById("form-titre");
const btnAnnulerEdition = document.getElementById("btn-annuler-edition");

let idEnEdition = null; // id (uuid) du produit en cours de modification, ou null pour un ajout
let produitsAdmin = [];
let utilisateurAffiche = null;

/* ---------- Authentification ---------- */
async function estAdmin(userId) {
  const { data, error } = await supabaseClient.from("admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) {
    console.error("Vérification admin impossible :", error);
    return false;
  }
  return !!data;
}

async function afficherSelonSession(session) {
  const userId = session?.user?.id || null;
  if (userId === utilisateurAffiche) return; // évite de tout recharger à chaque rafraîchissement du jeton
  utilisateurAffiche = userId;

  if (!userId) {
    loginSection.style.display = "block";
    panelSection.style.display = "none";
    return;
  }

  if (!(await estAdmin(userId))) {
    await supabaseClient.auth.signOut();
    loginErreur.textContent = "Ce compte n'a pas accès à l'espace de gestion.";
    loginErreur.style.display = "block";
    return;
  }

  loginSection.style.display = "none";
  panelSection.style.display = "block";
  chargerListeAdmin();
  chargerCommandes();
  chargerMessages();
}

supabaseClient.auth.getSession().then(({ data }) => afficherSelonSession(data.session));
supabaseClient.auth.onAuthStateChange((_event, session) => {
  // Ne pas appeler Supabase directement dans ce callback (risque de blocage) : on diffère.
  setTimeout(() => afficherSelonSession(session), 0);
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginErreur.style.display = "none";
  const bouton = loginForm.querySelector("button[type='submit']");
  const email = document.getElementById("login-email").value.trim();
  const motDePasse = document.getElementById("login-password").value;

  bouton.disabled = true;
  const { error } = await supabaseClient.auth.signInWithPassword({ email, password: motDePasse });
  bouton.disabled = false;
  if (error) {
    loginErreur.textContent = "E-mail ou mot de passe incorrect.";
    loginErreur.style.display = "block";
    return;
  }
  loginForm.reset();
});

btnLogout.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  reinitialiserFormulaire();
});

/* ---------- Lignes "détails" dynamiques (ex : Matière / Longueur) ---------- */
function ajouterLigneDetail(cle = "", valeur = "") {
  const ligne = document.createElement("div");
  ligne.className = "detail-row";

  const champCle = document.createElement("input");
  champCle.type = "text";
  champCle.className = "detail-cle";
  champCle.placeholder = "Nom (ex : Matière)";
  champCle.maxLength = 60;
  champCle.value = cle;

  const champValeur = document.createElement("input");
  champValeur.type = "text";
  champValeur.className = "detail-valeur";
  champValeur.placeholder = "Valeur (ex : Laiton doré)";
  champValeur.maxLength = 300;
  champValeur.value = typeof valeur === "string" ? valeur : String(valeur ?? "");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-supprimer-detail";
  btn.setAttribute("aria-label", "Supprimer cette ligne");
  btn.textContent = "✕";
  btn.addEventListener("click", () => ligne.remove());

  ligne.append(champCle, champValeur, btn);
  detailsRows.appendChild(ligne);
}

btnAjouterDetail.addEventListener("click", () => ajouterLigneDetail());

function lireDetailsFormulaire() {
  const details = {};
  detailsRows.querySelectorAll(".detail-row").forEach((ligne) => {
    const cle = ligne.querySelector(".detail-cle").value.trim();
    const valeur = ligne.querySelector(".detail-valeur").value.trim();
    if (cle) details[cle] = valeur;
  });
  return details;
}

function viderDetails() {
  detailsRows.textContent = "";
}

/* ---------- Génération automatique du slug à partir du nom ---------- */
const champNom = document.getElementById("produit-nom-input");
const champSlug = document.getElementById("produit-slug-input");
const SLUG_VALIDE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function genererSlug(texte) {
  return texte
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 120);
}

champNom.addEventListener("input", () => {
  if (!champSlug.dataset.modifieManuellement) {
    champSlug.value = genererSlug(champNom.value);
  }
});

champSlug.addEventListener("input", () => {
  champSlug.dataset.modifieManuellement = "1";
});

/* ---------- Image du produit ---------- */
const BUCKET_IMAGES = "produits";
const TAILLE_MAX_IMAGE = 5 * 1024 * 1024; // 5 Mo (même limite que le bucket)
const TYPES_IMAGES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};
const PREFIXE_URL_IMAGES = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_IMAGES}/`;

const champImage = document.getElementById("produit-image-input");
const imagePreviewWrap = document.getElementById("image-preview-wrap");
const imagePreview = document.getElementById("image-preview");
const btnSupprimerImage = document.getElementById("btn-supprimer-image");

let imageUrlActuelle = null; // url déjà enregistrée en base (en édition)
let imageSupprimee = false; // vrai si l'utilisateur a cliqué sur "Retirer la photo"

champImage.addEventListener("change", () => {
  const fichier = champImage.files[0];
  if (!fichier) return;
  imageSupprimee = false;
  imagePreview.src = URL.createObjectURL(fichier);
  imagePreviewWrap.style.display = "block";
});

btnSupprimerImage.addEventListener("click", () => {
  champImage.value = "";
  imagePreview.removeAttribute("src");
  imagePreviewWrap.style.display = "none";
  imageSupprimee = true;
});

function afficherApercuImage(url) {
  imageUrlActuelle = url || null;
  imageSupprimee = false;
  champImage.value = "";
  const sure = urlImageSure(url);
  if (sure) {
    imagePreview.src = sure;
    imagePreviewWrap.style.display = "block";
  } else {
    imagePreview.removeAttribute("src");
    imagePreviewWrap.style.display = "none";
  }
}

async function televerserImage(fichier) {
  const extension = TYPES_IMAGES[fichier.type];
  const nomFichier = `${crypto.randomUUID()}.${extension}`;

  const { error: erreurUpload } = await supabaseClient.storage
    .from(BUCKET_IMAGES)
    .upload(nomFichier, fichier, { cacheControl: "3600", upsert: false, contentType: fichier.type });

  if (erreurUpload) throw erreurUpload;

  const { data } = supabaseClient.storage.from(BUCKET_IMAGES).getPublicUrl(nomFichier);
  return data.publicUrl;
}

/** Supprime une ancienne photo du stockage (si elle vient bien de notre bucket). Sans bloquer en cas d'échec. */
async function supprimerImageStockage(url) {
  if (typeof url !== "string" || !url.startsWith(PREFIXE_URL_IMAGES)) return;
  const chemin = decodeURIComponent(url.slice(PREFIXE_URL_IMAGES.length).split("?")[0]);
  if (!chemin || chemin.includes("/")) return;
  const { error } = await supabaseClient.storage.from(BUCKET_IMAGES).remove([chemin]);
  if (error) console.warn("Ancienne photo non supprimée :", error);
}

/* ---------- Liste des produits (admin) ---------- */
async function chargerListeAdmin() {
  const { data, error } = await supabaseClient.from("produits").select("*").order("nom", { ascending: true });
  if (error) {
    console.error("Erreur de chargement des produits :", error);
    listeProduitsEl.innerHTML = `<p class="form-note" style="color:#b3261e;">Impossible de charger les produits.</p>`;
    return;
  }
  produitsAdmin = data || [];
  afficherListeAdmin(produitsAdmin);
}

function afficherListeAdmin(produits) {
  if (produits.length === 0) {
    listeProduitsEl.innerHTML = `<p>Aucun produit pour le moment. Ajoutez le premier ci-dessus.</p>`;
    return;
  }
  listeProduitsEl.innerHTML = `
    <p class="form-note" style="margin-bottom:16px;">
      Cliquez sur l'étoile ★ pour choisir le bijou et la couronne affichés en illustration sur la page d'accueil
      (un seul favori par catégorie). Cliquez à nouveau sur une étoile pleine pour la retirer.
    </p>
    <div class="admin-table-wrap">
    <table class="cart-table">
      <thead>
        <tr><th title="Favori de l'accueil">★</th><th></th><th>Produit</th><th>Catégorie</th><th>Prix</th><th></th></tr>
      </thead>
      <tbody>
        ${produits.map((p) => {
          const id = echapperHTML(p.id);
          const image = urlImageSure(p.image_url);
          return `
          <tr>
            <td>
              <button type="button" data-favori="${id}"
                aria-pressed="${p.favori ? "true" : "false"}"
                aria-label="${p.favori ? "Retirer des favoris de l'accueil" : "Mettre en favori sur l'accueil"}"
                title="${p.favori ? "Favori de l'accueil" : "Mettre en favori sur l'accueil"}"
                style="background:none;border:none;cursor:pointer;font-size:24px;line-height:1;padding:4px;color:${p.favori ? "#c9a227" : "#9a9a9a"};">${p.favori ? "★" : "☆"}</button>
            </td>
            <td>${image ? `<img src="${echapperHTML(image)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px;display:block;">` : ""}</td>
            <td>${echapperHTML(p.nom)}${p.tag ? ` <span class="product-tag">${echapperHTML(p.tag)}</span>` : ""}</td>
            <td>${echapperHTML(libelleCategorie(p.categorie))}</td>
            <td>${formaterPrix(p.prix)}</td>
            <td class="admin-actions">
              <button type="button" class="btn btn-outline btn-sm" data-modifier="${id}">Modifier</button>
              <button type="button" class="btn btn-supprimer btn-sm" data-supprimer="${id}">Supprimer</button>
            </td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
    </div>
  `;

  listeProduitsEl.querySelectorAll("[data-favori]").forEach((btn) => {
    btn.addEventListener("click", () => basculerFavori(btn.dataset.favori, btn));
  });
  listeProduitsEl.querySelectorAll("[data-modifier]").forEach((btn) => {
    btn.addEventListener("click", () => chargerProduitDansFormulaire(btn.dataset.modifier));
  });
  listeProduitsEl.querySelectorAll("[data-supprimer]").forEach((btn) => {
    btn.addEventListener("click", () => supprimerProduit(btn.dataset.supprimer));
  });
}

/* ---------- Favori (étoile) : un seul par catégorie ---------- */
async function basculerFavori(id, bouton) {
  const p = produitsAdmin.find((prod) => prod.id === id);
  if (!p) return;

  bouton.disabled = true;
  let erreur = null;

  if (p.favori) {
    ({ error: erreur } = await supabaseClient.from("produits").update({ favori: false }).eq("id", id));
  } else {
    // On retire l'ancien favori de la même catégorie, puis on pose le nouveau.
    ({ error: erreur } = await supabaseClient
      .from("produits")
      .update({ favori: false })
      .eq("categorie", p.categorie)
      .eq("favori", true));
    if (!erreur) {
      ({ error: erreur } = await supabaseClient.from("produits").update({ favori: true }).eq("id", id));
    }
  }

  if (erreur) {
    console.error("Erreur de mise à jour du favori :", erreur);
    alert("Le favori n'a pas pu être enregistré, merci de réessayer.");
    bouton.disabled = false;
    return;
  }
  chargerListeAdmin();
}

function chargerProduitDansFormulaire(id) {
  const p = produitsAdmin.find((prod) => prod.id === id);
  if (!p) return;

  idEnEdition = p.id;
  formTitre.textContent = "Modifier le produit";
  btnAnnulerEdition.style.display = "inline-flex";

  champNom.value = p.nom;
  champSlug.value = p.slug;
  champSlug.dataset.modifieManuellement = "1";
  document.getElementById("produit-categorie-input").value = p.categorie;
  document.getElementById("produit-prix-input").value = p.prix;
  document.getElementById("produit-description-input").value = p.description || "";
  document.getElementById("produit-tag-input").value = p.tag || "";

  afficherApercuImage(p.image_url);

  viderDetails();
  Object.entries(p.details || {}).forEach(([cle, valeur]) => ajouterLigneDetail(cle, valeur));

  window.scrollTo({ top: produitForm.offsetTop - 40, behavior: "smooth" });
}

btnAnnulerEdition.addEventListener("click", () => reinitialiserFormulaire());

function reinitialiserFormulaire() {
  idEnEdition = null;
  formTitre.textContent = "Ajouter un produit";
  btnAnnulerEdition.style.display = "none";
  produitForm.reset();
  champSlug.dataset.modifieManuellement = "";
  viderDetails();
  afficherApercuImage(null);
  document.getElementById("produit-form-erreur").style.display = "none";
}

/* ---------- Ajout / modification ---------- */
produitForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const erreurEl = document.getElementById("produit-form-erreur");
  erreurEl.style.display = "none";
  const afficherErreur = (message) => {
    erreurEl.textContent = message;
    erreurEl.style.display = "block";
  };

  const fichierImage = champImage.files[0];
  if (fichierImage && !TYPES_IMAGES[fichierImage.type]) {
    afficherErreur("Format de photo non accepté (JPG, PNG, WebP, AVIF ou GIF uniquement).");
    return;
  }
  if (fichierImage && fichierImage.size > TAILLE_MAX_IMAGE) {
    afficherErreur("L'image est trop lourde (5 Mo maximum).");
    return;
  }

  const donnees = {
    nom: champNom.value.trim(),
    slug: champSlug.value.trim().toLowerCase(),
    categorie: document.getElementById("produit-categorie-input").value,
    prix: Math.round(parseFloat(document.getElementById("produit-prix-input").value) * 100) / 100,
    description: document.getElementById("produit-description-input").value.trim(),
    tag: document.getElementById("produit-tag-input").value.trim() || null,
    details: lireDetailsFormulaire(),
  };

  if (!donnees.nom || !donnees.slug || !donnees.categorie || !Number.isFinite(donnees.prix)) {
    afficherErreur("Merci de remplir au moins le nom, l'identifiant web, la catégorie et le prix.");
    return;
  }
  if (!SLUG_VALIDE.test(donnees.slug) || donnees.slug.length > 120) {
    afficherErreur("L'identifiant web ne doit contenir que des lettres minuscules sans accent, des chiffres et des tirets (ex : collier-aurore).");
    return;
  }
  if (donnees.prix <= 0) {
    afficherErreur("Le prix doit être supérieur à 0.");
    return;
  }

  const bouton = produitForm.querySelector("button[type='submit']");
  const libelleOriginal = bouton.textContent;
  bouton.disabled = true;

  // Gestion de la photo : on l'envoie sur Supabase Storage avant d'enregistrer le produit.
  let nouvelleImage = null;
  try {
    if (fichierImage) {
      bouton.textContent = "Envoi de la photo...";
      nouvelleImage = await televerserImage(fichierImage);
      donnees.image_url = nouvelleImage;
    } else if (imageSupprimee) {
      donnees.image_url = null;
    } else if (idEnEdition) {
      donnees.image_url = imageUrlActuelle; // on garde la photo existante
    } else {
      donnees.image_url = null;
    }
  } catch (erreurUpload) {
    console.error("Erreur d'envoi de la photo :", erreurUpload);
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
    afficherErreur("L'envoi de la photo a échoué, merci de réessayer.");
    return;
  }

  bouton.textContent = "Enregistrement...";

  let error;
  if (idEnEdition) {
    ({ error } = await supabaseClient.from("produits").update(donnees).eq("id", idEnEdition));
  } else {
    ({ error } = await supabaseClient.from("produits").insert(donnees));
  }

  bouton.disabled = false;
  bouton.textContent = libelleOriginal;

  if (error) {
    console.error("Erreur d'enregistrement du produit :", error);
    if (nouvelleImage) supprimerImageStockage(nouvelleImage); // photo devenue inutile
    afficherErreur(
      error.code === "23505" || (error.message && error.message.includes("duplicate"))
        ? "Cet identifiant web (slug) est déjà utilisé par un autre produit."
        : "Une erreur est survenue, merci de vérifier les champs et de réessayer."
    );
    return;
  }

  // L'ancienne photo a été remplacée ou retirée : on la supprime du stockage
  if (idEnEdition && imageUrlActuelle && donnees.image_url !== imageUrlActuelle) {
    supprimerImageStockage(imageUrlActuelle);
  }

  reinitialiserFormulaire();
  chargerListeAdmin();
});

/* ---------- Suppression ---------- */
async function supprimerProduit(id) {
  const p = produitsAdmin.find((prod) => prod.id === id);
  if (!p) return;
  if (!confirm(`Supprimer définitivement « ${p.nom} » ?`)) return;
  const { error } = await supabaseClient.from("produits").delete().eq("id", id);
  if (error) {
    console.error("Erreur de suppression :", error);
    alert("La suppression a échoué, merci de réessayer.");
    return;
  }
  if (p.image_url) supprimerImageStockage(p.image_url);
  if (idEnEdition === id) reinitialiserFormulaire();
  chargerListeAdmin();
}

/* ---------- Commandes (lecture seule) ---------- */
const LIBELLES_STATUT = {
  en_attente: "En attente de paiement",
  payee: "Payée",
  annulee: "Annulée",
  expiree: "Expirée",
};

async function chargerCommandes() {
  if (!listeCommandesEl) return;
  const { data, error } = await supabaseClient
    .from("commandes")
    .select("id, created_at, nom_client, email_client, adresse, total, statut, paye_le, commande_lignes(nom_produit, quantite, prix_unitaire)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("Erreur de chargement des commandes :", error);
    listeCommandesEl.innerHTML = `<p class="form-note" style="color:#b3261e;">Impossible de charger les commandes.</p>`;
    return;
  }
  const filtre = document.getElementById("filtre-commandes");
  const seulementPayees = !filtre || filtre.checked;
  const commandes = (data || []).filter((c) => !seulementPayees || c.statut === "payee");
  if (commandes.length === 0) {
    listeCommandesEl.innerHTML = `<p>Aucune commande à afficher.</p>`;
    return;
  }
  listeCommandesEl.innerHTML = commandes.map((c) => `
    <details class="admin-item">
      <summary>
        <strong>${new Date(c.created_at).toLocaleString("fr-FR")}</strong> —
        ${echapperHTML(c.nom_client)} — ${formaterPrix(c.total)} —
        <span class="admin-statut admin-statut-${echapperHTML(c.statut)}">${echapperHTML(LIBELLES_STATUT[c.statut] || c.statut)}</span>
      </summary>
      <p><strong>E-mail :</strong> ${echapperHTML(c.email_client)}</p>
      <p><strong>Adresse :</strong><br>${echapperHTML(c.adresse).replace(/\n/g, "<br>")}</p>
      <ul>
        ${(c.commande_lignes || []).map((l) =>
          `<li>${echapperHTML(l.nom_produit)} × ${Number(l.quantite)} (${formaterPrix(l.prix_unitaire)} l'unité)</li>`
        ).join("")}
      </ul>
      <p class="form-note">Référence : ${echapperHTML(c.id)}</p>
    </details>
  `).join("");
}

document.getElementById("filtre-commandes")?.addEventListener("change", chargerCommandes);

/* ---------- Messages de contact (lecture seule) ---------- */
const LIBELLES_SUJET = {
  question: "Question sur un produit",
  "sur-mesure": "Commande sur-mesure",
  commande: "Suivi de commande",
  autre: "Autre",
};

async function chargerMessages() {
  if (!listeMessagesEl) return;
  const { data, error } = await supabaseClient
    .from("messages_contact")
    .select("id, created_at, nom, email, sujet, message")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("Erreur de chargement des messages :", error);
    listeMessagesEl.innerHTML = `<p class="form-note" style="color:#b3261e;">Impossible de charger les messages.</p>`;
    return;
  }
  if (!data || data.length === 0) {
    listeMessagesEl.innerHTML = `<p>Aucun message pour le moment.</p>`;
    return;
  }
  listeMessagesEl.innerHTML = data.map((m) => `
    <details class="admin-item">
      <summary>
        <strong>${new Date(m.created_at).toLocaleString("fr-FR")}</strong> —
        ${echapperHTML(m.nom)} — ${echapperHTML(LIBELLES_SUJET[m.sujet] || m.sujet || "")}
      </summary>
      <p><strong>E-mail :</strong> ${echapperHTML(m.email)}</p>
      <p style="white-space:pre-wrap;">${echapperHTML(m.message)}</p>
    </details>
  `).join("");
}
