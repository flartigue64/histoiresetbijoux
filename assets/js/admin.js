/**
 * admin.js
 * Utilisé uniquement par admin.html.
 * Réservé à la personne qui possède un compte Supabase Auth (créé une fois
 * dans le tableau de bord Supabase — voir les instructions fournies).
 * Permet d'ajouter, modifier et supprimer des produits sans toucher au code,
 * et de choisir (étoile) le bijou et la couronne mis en avant sur l'accueil.
 */

const loginSection = document.getElementById("admin-login");
const panelSection = document.getElementById("admin-panel");
const loginForm = document.getElementById("login-form");
const loginErreur = document.getElementById("login-erreur");
const btnLogout = document.getElementById("btn-logout");
const produitForm = document.getElementById("produit-form");
const listeProduitsEl = document.getElementById("liste-produits");
const detailsRows = document.getElementById("details-rows");
const btnAjouterDetail = document.getElementById("btn-ajouter-detail");
const formTitre = document.getElementById("form-titre");
const btnAnnulerEdition = document.getElementById("btn-annuler-edition");

let idEnEdition = null; // id (uuid) du produit en cours de modification, ou null pour un ajout

/* ---------- Authentification ---------- */
function afficherSelonSession(session) {
  if (session) {
    loginSection.style.display = "none";
    panelSection.style.display = "block";
    chargerListeAdmin();
  } else {
    loginSection.style.display = "block";
    panelSection.style.display = "none";
  }
}

supabaseClient.auth.getSession().then(({ data }) => afficherSelonSession(data.session));
supabaseClient.auth.onAuthStateChange((_event, session) => afficherSelonSession(session));

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginErreur.style.display = "none";
  const email = document.getElementById("login-email").value.trim();
  const motDePasse = document.getElementById("login-password").value;

  const { error } = await supabaseClient.auth.signInWithPassword({ email, password: motDePasse });
  if (error) {
    loginErreur.textContent = "E-mail ou mot de passe incorrect.";
    loginErreur.style.display = "block";
    return;
  }
  loginForm.reset();
});

btnLogout.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
});

/* ---------- Lignes "détails" dynamiques (ex : Matière / Longueur) ---------- */
function ajouterLigneDetail(cle = "", valeur = "") {
  const ligne = document.createElement("div");
  ligne.className = "detail-row";
  ligne.innerHTML = `
    <input type="text" class="detail-cle" placeholder="Nom (ex : Matière)" value="${cle}">
    <input type="text" class="detail-valeur" placeholder="Valeur (ex : Laiton doré)" value="${valeur}">
    <button type="button" class="btn-supprimer-detail" aria-label="Supprimer cette ligne">✕</button>
  `;
  ligne.querySelector(".btn-supprimer-detail").addEventListener("click", () => ligne.remove());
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
  detailsRows.innerHTML = "";
}

/* ---------- Génération automatique du slug à partir du nom ---------- */
const champNom = document.getElementById("produit-nom-input");
const champSlug = document.getElementById("produit-slug-input");

function genererSlug(texte) {
  return texte
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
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
const BUCKET_IMAGES = "produits"; // nom du bucket Supabase Storage (à créer si besoin, voir instructions)
const TAILLE_MAX_IMAGE = 5 * 1024 * 1024; // 5 Mo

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
  const lecteur = new FileReader();
  lecteur.onload = () => {
    imagePreview.src = lecteur.result;
    imagePreviewWrap.style.display = "block";
  };
  lecteur.readAsDataURL(fichier);
});

btnSupprimerImage.addEventListener("click", () => {
  champImage.value = "";
  imagePreview.src = "";
  imagePreviewWrap.style.display = "none";
  imageSupprimee = true;
});

function afficherApercuImage(url) {
  imageUrlActuelle = url || null;
  imageSupprimee = false;
  champImage.value = "";
  if (url) {
    imagePreview.src = url;
    imagePreviewWrap.style.display = "block";
  } else {
    imagePreview.src = "";
    imagePreviewWrap.style.display = "none";
  }
}

async function televerserImage(fichier) {
  const extension = (fichier.name.split(".").pop() || "jpg").toLowerCase();
  const nomFichier = `${crypto.randomUUID()}.${extension}`;

  const { error: erreurUpload } = await supabaseClient.storage
    .from(BUCKET_IMAGES)
    .upload(nomFichier, fichier, { cacheControl: "3600", upsert: false });

  if (erreurUpload) throw erreurUpload;

  const { data } = supabaseClient.storage.from(BUCKET_IMAGES).getPublicUrl(nomFichier);
  return data.publicUrl;
}

/* ---------- Liste des produits (admin) ---------- */
async function chargerListeAdmin() {
  const { data, error } = await supabaseClient.from("produits").select("*").order("nom", { ascending: true });
  if (error) {
    console.error("Erreur de chargement des produits :", error);
    listeProduitsEl.innerHTML = `<p class="form-note" style="color:#b3261e;">Impossible de charger les produits.</p>`;
    return;
  }
  afficherListeAdmin(data);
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
    <table class="cart-table">
      <thead>
        <tr><th title="Favori de l'accueil">★</th><th></th><th>Produit</th><th>Catégorie</th><th>Prix</th><th></th></tr>
      </thead>
      <tbody>
        ${produits.map((p) => `
          <tr>
            <td>
              <button type="button" data-favori="${p.id}"
                aria-pressed="${p.favori ? "true" : "false"}"
                aria-label="${p.favori ? "Retirer des favoris de l'accueil" : "Mettre en favori sur l'accueil"}"
                title="${p.favori ? "Favori de l'accueil" : "Mettre en favori sur l'accueil"}"
                style="background:none;border:none;cursor:pointer;font-size:24px;line-height:1;padding:4px;color:${p.favori ? "#c9a227" : "#9a9a9a"};">${p.favori ? "★" : "☆"}</button>
            </td>
            <td>${p.image_url ? `<img src="${p.image_url}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px;display:block;">` : ""}</td>
            <td>${p.nom}${p.tag ? ` <span class="product-tag">${p.tag}</span>` : ""}</td>
            <td>${p.categorie === "bijoux" ? "Bijoux" : "Couronne de fleurs"}</td>
            <td>${formaterPrix(p.prix)}</td>
            <td class="admin-actions">
              <button type="button" class="btn btn-outline btn-sm" data-modifier="${p.id}">Modifier</button>
              <button type="button" class="btn btn-supprimer btn-sm" data-supprimer="${p.id}">Supprimer</button>
            </td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;

  listeProduitsEl.querySelectorAll("[data-favori]").forEach((btn) => {
    btn.addEventListener("click", () => basculerFavori(btn.dataset.favori, produits, btn));
  });
  listeProduitsEl.querySelectorAll("[data-modifier]").forEach((btn) => {
    btn.addEventListener("click", () => chargerProduitDansFormulaire(btn.dataset.modifier, produits));
  });
  listeProduitsEl.querySelectorAll("[data-supprimer]").forEach((btn) => {
    btn.addEventListener("click", () => supprimerProduit(btn.dataset.supprimer));
  });
}

/* ---------- Favori (étoile) : un seul par catégorie ---------- */
async function basculerFavori(id, produits, bouton) {
  const p = produits.find((prod) => prod.id === id);
  if (!p) return;

  bouton.disabled = true;
  let erreur = null;

  if (p.favori) {
    // Déjà favori : on le retire.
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
    alert("Le favori n'a pas pu être enregistré. Vérifiez que la colonne « favori » a bien été ajoutée dans Supabase.");
    bouton.disabled = false;
    return;
  }
  chargerListeAdmin();
}

function chargerProduitDansFormulaire(id, produits) {
  const p = produits.find((prod) => prod.id === id);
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
}

/* ---------- Ajout / modification ---------- */
produitForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const erreurEl = document.getElementById("produit-form-erreur");
  erreurEl.style.display = "none";

  const fichierImage = champImage.files[0];
  if (fichierImage && fichierImage.size > TAILLE_MAX_IMAGE) {
    erreurEl.textContent = "L'image est trop lourde (5 Mo maximum).";
    erreurEl.style.display = "block";
    return;
  }

  const donnees = {
    nom: champNom.value.trim(),
    slug: champSlug.value.trim(),
    categorie: document.getElementById("produit-categorie-input").value,
    prix: parseFloat(document.getElementById("produit-prix-input").value),
    description: document.getElementById("produit-description-input").value.trim(),
    tag: document.getElementById("produit-tag-input").value.trim() || null,
    details: lireDetailsFormulaire(),
  };

  if (!donnees.nom || !donnees.slug || !donnees.categorie || isNaN(donnees.prix)) {
    erreurEl.textContent = "Merci de remplir au moins le nom, l'identifiant web, la catégorie et le prix.";
    erreurEl.style.display = "block";
    return;
  }

  const bouton = produitForm.querySelector("button[type='submit']");
  const libelleOriginal = bouton.textContent;
  bouton.disabled = true;

  // Gestion de la photo : on l'envoie sur Supabase Storage avant d'enregistrer le produit.
  try {
    if (fichierImage) {
      bouton.textContent = "Envoi de la photo...";
      donnees.image_url = await televerserImage(fichierImage);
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
    erreurEl.textContent = "L'envoi de la photo a échoué, merci de réessayer.";
    erreurEl.style.display = "block";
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
    erreurEl.textContent = error.message && error.message.includes("duplicate")
      ? "Cet identifiant web (slug) est déjà utilisé par un autre produit."
      : "Une erreur est survenue, merci de réessayer.";
    erreurEl.style.display = "block";
    return;
  }

  reinitialiserFormulaire();
  chargerListeAdmin();
});

/* ---------- Suppression ---------- */
async function supprimerProduit(id) {
  if (!confirm("Supprimer définitivement ce produit ?")) return;
  const { error } = await supabaseClient.from("produits").delete().eq("id", id);
  if (error) {
    console.error("Erreur de suppression :", error);
    alert("La suppression a échoué, merci de réessayer.");
    return;
  }
  chargerListeAdmin();
}
