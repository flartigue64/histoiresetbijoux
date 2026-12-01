/**
 * admin.js
 * Utilisé uniquement par admin.html (chargé après produits.js et main.js).
 * Réservé aux comptes Supabase Auth présents dans la table "admins".
 * La vraie protection est côté base (RLS) : ce fichier ne fait qu'afficher l'interface.
 *
 * Permet d'ajouter, modifier et supprimer des produits (avec stock) sans toucher au code,
 * de choisir (étoile) le bijou et la couronne mis en avant sur l'accueil,
 * de suivre les commandes (préparée / expédiée + suivi colis), de modérer les avis,
 * de consulter les messages et les statistiques de visite, et d'exporter les données (CSV).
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
const listeAvisEl = document.getElementById("liste-avis");
const statsEl = document.getElementById("stats-visites");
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

  // Les visites de l'admin ne sont pas comptées dans les statistiques
  try { localStorage.setItem("judit_sans_stats", "1"); } catch (e) {}

  loginSection.style.display = "none";
  panelSection.style.display = "block";
  await chargerCategoriesAdmin(); // les noms des catégories servent à la liste des produits
  await chargerListeAdmin(); // d'abord les produits : leurs noms servent aux avis et aux statistiques
  chargerReglagesLivraison();
  chargerCommandes();
  chargerAvisAdmin();
  chargerMessages();
  chargerStats();
  chargerNewsletter();
  chargerApercuNewsletter();
  chargerCodes();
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
    .normalize("NFD").replace(/\p{M}/gu, "")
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
let fichierImageChoisi = null; // photo principale choisie (déjà convertie si elle était en HEIC)
let imageSupprimee = false; // vrai si l'utilisateur a cliqué sur "Retirer la photo"

/* ---------- Photos supplémentaires (galerie de la fiche produit) ---------- */
const MAX_PHOTOS_SUPP = 8;
const champImagesSupp = document.getElementById("produit-images-input");
const imagesSuppEl = document.getElementById("images-supp");
let imagesSupp = []; // { url } déjà en ligne, ou { fichier, apercu } à envoyer
let imagesSuppInitiales = []; // urls enregistrées en base au début de la modification

function afficherImagesSupp() {
  if (!imagesSuppEl) return;
  imagesSuppEl.textContent = "";
  imagesSupp.forEach((item, i) => {
    const fig = document.createElement("figure");
    const img = document.createElement("img");
    img.src = item.url || item.apercu;
    img.alt = `Photo supplémentaire ${i + 1}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-outline btn-sm";
    btn.textContent = "Retirer";
    btn.addEventListener("click", () => {
      if (item.apercu) URL.revokeObjectURL(item.apercu);
      imagesSupp.splice(i, 1);
      afficherImagesSupp();
    });
    fig.append(img, btn);
    imagesSuppEl.appendChild(fig);
  });
}

champImagesSupp?.addEventListener("change", async () => {
  const erreurEl = document.getElementById("produit-form-erreur");
  erreurEl.style.display = "none";
  const fichiers = [...champImagesSupp.files];
  champImagesSupp.value = "";
  const refusees = [];
  let tropDePhotos = false;
  for (const brut of fichiers) {
    if (imagesSupp.length >= MAX_PHOTOS_SUPP) {
      tropDePhotos = true;
      break;
    }
    const verdict = verifierFichierImage(brut);
    if (verdict) {
      refusees.push(`« ${brut.name} » : ${verdict}`);
      continue;
    }
    const fichier = await convertirSiHeic(brut);
    if (!fichier) {
      refusees.push(`« ${brut.name} » : ${MESSAGE_HEIC}`);
      continue;
    }
    imagesSupp.push({ fichier, apercu: URL.createObjectURL(fichier) });
  }
  afficherImagesSupp();
  const messages = [...refusees];
  if (tropDePhotos) messages.push(`${MAX_PHOTOS_SUPP} photos supplémentaires au maximum : les suivantes n'ont pas été ajoutées.`);
  if (messages.length) {
    erreurEl.textContent = `Photo${refusees.length > 1 ? "s" : ""} non ajoutée${refusees.length > 1 ? "s" : ""} : ${messages.join(" ")}`;
    erreurEl.style.display = "block";
  }
});

function chargerImagesSupp(urls) {
  imagesSupp.forEach((it) => it.apercu && URL.revokeObjectURL(it.apercu));
  imagesSuppInitiales = Array.isArray(urls) ? urls.filter((u) => urlImageSure(u)) : [];
  imagesSupp = imagesSuppInitiales.map((url) => ({ url }));
  afficherImagesSupp();
}

champImage.addEventListener("change", async () => {
  const brut = champImage.files[0];
  if (!brut) return;
  const erreurEl = document.getElementById("produit-form-erreur");
  erreurEl.style.display = "none";
  const verdict = verifierFichierImage(brut);
  const fichier = verdict ? null : await convertirSiHeic(brut);
  if (!fichier) {
    champImage.value = "";
    erreurEl.textContent = `Photo non ajoutée : ${verdict || MESSAGE_HEIC}`;
    erreurEl.style.display = "block";
    return;
  }
  fichierImageChoisi = fichier;
  imageSupprimee = false;
  imagePreview.src = URL.createObjectURL(fichier);
  imagePreviewWrap.style.display = "block";
});

btnSupprimerImage.addEventListener("click", () => {
  champImage.value = "";
  fichierImageChoisi = null;
  imagePreview.removeAttribute("src");
  imagePreviewWrap.style.display = "none";
  imageSupprimee = true;
});

function afficherApercuImage(url) {
  imageUrlActuelle = url || null;
  imageSupprimee = false;
  champImage.value = "";
  fichierImageChoisi = null;
  const sure = urlImageSure(url);
  if (sure) {
    imagePreview.src = sure;
    imagePreviewWrap.style.display = "block";
  } else {
    imagePreview.removeAttribute("src");
    imagePreviewWrap.style.display = "none";
  }
}

/**
 * Allège la photo avant envoi : 1600 px maximum, format WebP (JPEG si le navigateur ne sait pas
 * produire du WebP). Les GIF (animations) sont envoyés tels quels. Si la version compressée
 * n'est pas plus légère, l'originale est conservée.
 */
const COTE_MAX_IMAGE = 1600;
const TAILLE_MAX_AVANT_COMPRESSION = 25 * 1024 * 1024;
const MESSAGE_HEIC = "photo d'iPhone (HEIC) que ce navigateur ne sait pas lire. Ouvrez l'admin depuis l'iPhone ou un Mac (Safari), ou réglez l'iPhone sur Réglages > Appareil photo > Formats > « Le plus compatible ».";

/** Photo d'iPhone au format HEIC/HEIF (le type est parfois vide sous Windows : on regarde aussi l'extension). */
function estHeic(fichier) {
  return /^image\/hei[cf]/i.test(fichier.type) || /\.hei[cf]$/i.test(fichier.name || "");
}

/** Renvoie un message si le fichier ne peut pas être utilisé, sinon "". */
function verifierFichierImage(fichier) {
  if (!TYPES_IMAGES[fichier.type] && !estHeic(fichier)) return "format non accepté (JPG, PNG, WebP, AVIF, GIF ou HEIC).";
  if (fichier.size > TAILLE_MAX_AVANT_COMPRESSION) return "photo trop lourde (25 Mo maximum).";
  return "";
}

/** Dessine une image dans un canvas, via createImageBitmap ou, à défaut, une balise <img>. */
async function dessinerImage(fichier, coteMax) {
  let source;
  let largeur;
  let hauteur;
  let liberer = () => {};
  try {
    source = await createImageBitmap(fichier);
    largeur = source.width;
    hauteur = source.height;
    liberer = () => source.close?.();
  } catch (e) {
    const url = URL.createObjectURL(fichier);
    source = new Image();
    source.src = url;
    try {
      await source.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
    largeur = source.naturalWidth;
    hauteur = source.naturalHeight;
  }
  if (!largeur || !hauteur) throw new Error("Image illisible");
  const ratio = Math.min(1, coteMax / Math.max(largeur, hauteur));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(largeur * ratio);
  canvas.height = Math.round(hauteur * ratio);
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  liberer();
  return canvas;
}

/** Convertit une photo HEIC en JPEG (si le navigateur sait la lire). null si impossible. */
async function convertirSiHeic(fichier) {
  if (!estHeic(fichier)) return fichier;
  try {
    const canvas = await dessinerImage(fichier, COTE_MAX_IMAGE);
    const blob = await canvasVersBlob(canvas, "image/jpeg", 0.88);
    if (!blob) return null;
    const nom = (fichier.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], nom, { type: "image/jpeg" });
  } catch (e) {
    console.warn("Photo HEIC illisible dans ce navigateur :", e);
    return null;
  }
}

function canvasVersBlob(canvas, type, qualite) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, qualite));
}

async function compresserImage(fichier) {
  if (fichier.type === "image/gif") return fichier;
  try {
    const canvas = await dessinerImage(fichier, COTE_MAX_IMAGE);
    let blob = await canvasVersBlob(canvas, "image/webp", 0.82);
    if (!blob || blob.type !== "image/webp") blob = await canvasVersBlob(canvas, "image/jpeg", 0.85);
    if (!blob || blob.size >= fichier.size) return fichier;
    return new File([blob], `photo.${TYPES_IMAGES[blob.type]}`, { type: blob.type });
  } catch (e) {
    console.warn("Compression impossible, envoi de la photo d'origine :", e);
    return fichier;
  }
}

async function televerserImage(fichierOriginal) {
  const fichier = await compresserImage(fichierOriginal);
  if (fichier.size > TAILLE_MAX_IMAGE) throw new Error("Image trop lourde même après compression");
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
  if (categoriesAdmin.length) afficherCategoriesAdmin(); // nombre de produits par catégorie
  chargerEtatPublication();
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
        <tr><th title="Favori de l'accueil">★</th><th></th><th>Produit</th><th>Catégorie</th><th>Prix</th><th>Stock</th><th></th></tr>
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
            <td>${p.stock === null || p.stock === undefined
              ? `<span title="Réalisé à la commande">∞</span>`
              : p.stock === 0 ? `<strong style="color:var(--danger);">Épuisé</strong>` : Number(p.stock)}</td>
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
  champSlug.readOnly = true;
  document.getElementById("produit-form-succes").style.display = "none";
  remplirSelectCategories(p.categorie);
  document.getElementById("produit-categorie-input").value = p.categorie;
  document.getElementById("produit-prix-input").value = p.prix;
  document.getElementById("produit-description-input").value = p.description || "";
  document.getElementById("produit-tag-input").value = p.tag || "";
  document.getElementById("produit-stock-input").value = p.stock ?? "";

  afficherApercuImage(p.image_url);
  chargerImagesSupp(p.images);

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
  champSlug.readOnly = false;
  viderDetails();
  afficherApercuImage(null);
  chargerImagesSupp([]);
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

  const succesEl = document.getElementById("produit-form-succes");
  if (succesEl) succesEl.style.display = "none";
  const fichierImage = fichierImageChoisi;
  if (fichierImage && !TYPES_IMAGES[fichierImage.type]) {
    afficherErreur("Format de photo non accepté (JPG, PNG, WebP, AVIF, GIF ou HEIC uniquement).");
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
  const stockSaisi = document.getElementById("produit-stock-input").value.trim();
  donnees.stock = stockSaisi === "" ? null : parseInt(stockSaisi, 10);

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
  if (donnees.stock !== null && (!Number.isInteger(donnees.stock) || donnees.stock < 0)) {
    afficherErreur("Le stock doit être un nombre entier positif (ou vide pour « sur commande »).");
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

  // Photos supplémentaires : envoi des nouvelles, dans l'ordre affiché
  const nouvellesSupp = [];
  try {
    const urls = [];
    for (const item of imagesSupp) {
      if (item.url) {
        urls.push(item.url);
      } else {
        bouton.textContent = `Envoi des photos (${nouvellesSupp.length + 1})...`;
        const url = await televerserImage(item.fichier);
        nouvellesSupp.push(url);
        urls.push(url);
      }
    }
    donnees.images = urls;
  } catch (erreurUpload) {
    console.error("Erreur d'envoi d'une photo supplémentaire :", erreurUpload);
    nouvellesSupp.forEach(supprimerImageStockage);
    if (nouvelleImage) supprimerImageStockage(nouvelleImage);
    bouton.disabled = false;
    bouton.textContent = libelleOriginal;
    afficherErreur("L'envoi d'une photo supplémentaire a échoué, merci de réessayer.");
    return;
  }

  bouton.textContent = "Enregistrement...";

  let error;
  const etaitEnEdition = Boolean(idEnEdition);
  if (idEnEdition) {
    // L'identifiant web ne change plus après la création (la base le refuse aussi)
    const { slug: _slugFige, ...modifications } = donnees;
    ({ error } = await supabaseClient.from("produits").update(modifications).eq("id", idEnEdition));
  } else {
    ({ error } = await supabaseClient.from("produits").insert(donnees));
  }

  bouton.disabled = false;
  bouton.textContent = libelleOriginal;

  if (error) {
    console.error("Erreur d'enregistrement du produit :", error);
    if (nouvelleImage) supprimerImageStockage(nouvelleImage); // photo devenue inutile
    nouvellesSupp.forEach(supprimerImageStockage);
    afficherErreur(
      error.code === "23505" || (error.message && error.message.includes("duplicate"))
        ? "Cet identifiant web (slug) est déjà utilisé par un autre produit."
        : error.message && error.message.includes("Identifiant web non modifiable")
          ? "L'identifiant web d'un produit ne peut plus être changé après sa création."
          : error.code === "23503"
            ? "Cette catégorie n'existe plus : rechargez la page et choisissez-en une autre."
            : "Une erreur est survenue, merci de vérifier les champs et de réessayer."
    );
    return;
  }

  // L'ancienne photo a été remplacée ou retirée : on la supprime du stockage
  if (idEnEdition && imageUrlActuelle && donnees.image_url !== imageUrlActuelle) {
    supprimerImageStockage(imageUrlActuelle);
  }
  // Photos supplémentaires retirées pendant la modification : supprimées du stockage
  if (idEnEdition) {
    imagesSuppInitiales.filter((u) => !donnees.images.includes(u)).forEach(supprimerImageStockage);
  }

  const nomEnregistre = donnees.nom;
  reinitialiserFormulaire();
  chargerListeAdmin();
  if (succesEl) {
    succesEl.textContent = etaitEnEdition
      ? `Modifications de « ${nomEnregistre} » enregistrées ✓ Elles sont visibles tout de suite sur le site.`
      : `« ${nomEnregistre} » est ajouté à la boutique ✓`;
    succesEl.style.display = "block";
  }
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
  (p.images || []).forEach(supprimerImageStockage);
  if (idEnEdition === id) reinitialiserFormulaire();
  chargerListeAdmin();
}

/* ---------- Commandes : suivi de préparation et d'expédition ---------- */
const LIBELLES_STATUT = {
  en_attente: "En attente de paiement",
  payee: "Payée — à préparer",
  preparee: "Préparée",
  expediee: "Expédiée",
  annulee: "Annulée",
  expiree: "Expirée",
  remboursee: "Remboursée",
};
const FILTRES_COMMANDES = {
  a_traiter: ["payee", "preparee"],
  expediees: ["expediee"],
  payees: ["payee", "preparee", "expediee"],
  remboursees: ["remboursee"],
  toutes: null,
};
let commandesAdmin = [];
const commandesGardeesVisibles = new Set(); // commandes modifiées à l'instant : restent affichées quel que soit le filtre

/** Adresse publique du site (même dossier que admin.html) */
function adresseSite(page) {
  return new URL(page, location.href).href;
}

function lienAvis(c) {
  return adresseSite(`avis.html?c=${encodeURIComponent(c.avis_token)}`);
}

function mailtoExpedition(c) {
  const suivi = c.numero_suivi
    ? `\nTransporteur : ${c.transporteur || "—"}\nNuméro de suivi : ${c.numero_suivi}\n`
    : "\n";
  const corps =
`Bonjour ${c.nom_client},

Bonne nouvelle : votre commande Histoire et bijoux vient d'être expédiée !
${suivi}
Récapitulatif :
${(c.commande_lignes || []).map((l) => `- ${l.nom_produit} × ${l.quantite}`).join("\n")}

Une fois votre colis reçu, vous pouvez donner votre avis sur vos pièces ici :
${lienAvis(c)}

Merci pour votre confiance,
Histoire et bijoux`;
  return `mailto:${encodeURIComponent(c.email_client)}?subject=${encodeURIComponent("Votre commande Histoire et bijoux est en route")}&body=${encodeURIComponent(corps)}`;
}

async function chargerCommandes() {
  if (!listeCommandesEl) return;
  const { data, error } = await supabaseClient
    .from("commandes")
    .select("id, created_at, nom_client, email_client, adresse, livraison, remise, mode_livraison, total, statut, paye_le, transporteur, numero_suivi, expedie_le, avis_token, alerte_stock, rembourse, rembourse_le, stock_remis, commande_lignes(nom_produit, quantite, prix_unitaire)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    console.error("Erreur de chargement des commandes :", error);
    listeCommandesEl.innerHTML = `<p class="form-note" style="color:var(--danger);">Impossible de charger les commandes.</p>`;
    return;
  }
  commandesAdmin = Array.isArray(data) ? data : [];
  afficherCommandes();
}

function afficherCommandes() {
  const filtre = document.getElementById("filtre-commandes")?.value || "a_traiter";
  const statuts = FILTRES_COMMANDES[filtre];
  const commandes = commandesAdmin.filter((c) => !statuts || statuts.includes(c.statut) || commandesGardeesVisibles.has(c.id));
  const aTraiter = commandesAdmin.filter((c) => c.statut === "payee").length;
  const resume = document.getElementById("commandes-resume");
  if (resume) resume.textContent = aTraiter ? `${aTraiter} commande${aTraiter > 1 ? "s" : ""} à préparer` : "Aucune commande en attente de préparation";

  if (commandes.length === 0) {
    listeCommandesEl.innerHTML = `<p>Aucune commande à afficher.</p>`;
    return;
  }
  listeCommandesEl.innerHTML = commandes.map((c) => {
    const id = echapperHTML(c.id);
    const suivable = ["payee", "preparee", "expediee"].includes(c.statut);
    return `
    <details class="admin-item" data-commande="${id}">
      <summary>
        <strong>${new Date(c.created_at).toLocaleString("fr-FR")}</strong> —
        ${c.alerte_stock ? `<span style="color:var(--danger);" title="Stock insuffisant">⚠</span>` : ""}
        ${echapperHTML(c.nom_client)} — ${formaterPrix(c.total)} —
        <span class="admin-statut admin-statut-${echapperHTML(c.statut)}">${echapperHTML(LIBELLES_STATUT[c.statut] || c.statut)}</span>
      </summary>
      ${c.alerte_stock ? `<p class="form-note" style="color:var(--danger); font-weight:600;">⚠ Stock insuffisant au moment du paiement : une pièce de cette commande était déjà vendue. Proposez à la cliente de la refaire sur commande, ou remboursez-la avec le bouton « Annuler et rembourser ».</p>` : ""}
      ${blocRemboursement(c)}
      <p><strong>E-mail :</strong> ${echapperHTML(c.email_client)}</p>
      <p><strong>Adresse :</strong><br>${echapperHTML(c.adresse).replace(/\n/g, "<br>")}</p>
      <p><strong>Livraison :</strong> ${echapperHTML(c.mode_livraison || "—")} (${formaterPrix(c.livraison)})${Number(c.remise) > 0 ? ` — <strong>Code promo :</strong> −${formaterPrix(c.remise)}` : ""}</p>
      <ul>
        ${(c.commande_lignes || []).map((l) =>
          `<li>${echapperHTML(l.nom_produit)} × ${Number(l.quantite)} (${formaterPrix(l.prix_unitaire)} l'unité)</li>`
        ).join("")}
      </ul>
      ${c.expedie_le ? `<p class="form-note">Expédiée le ${new Date(c.expedie_le).toLocaleDateString("fr-FR")}</p>` : ""}
      ${suivable ? `
      <div class="suivi-form">
        <div class="field">
          <label for="statut-${id}">Étape</label>
          <select id="statut-${id}" data-champ="statut">
            ${["payee", "preparee", "expediee"].map((st) =>
              `<option value="${st}" ${c.statut === st ? "selected" : ""}>${LIBELLES_STATUT[st]}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="transporteur-${id}">Transporteur</label>
          <input id="transporteur-${id}" data-champ="transporteur" maxlength="60" list="transporteurs" value="${echapperHTML(c.transporteur || "")}" placeholder="Ex : Colissimo">
        </div>
        <div class="field">
          <label for="suivi-${id}">Numéro de suivi</label>
          <input id="suivi-${id}" data-champ="numero_suivi" maxlength="100" value="${echapperHTML(c.numero_suivi || "")}" placeholder="Ex : 6A12345678901">
        </div>
      </div>
      <div class="admin-actions" style="flex-wrap:wrap; margin-top:12px;">
        <button type="button" class="btn btn-primary btn-sm" data-enregistrer-suivi="${id}">Enregistrer</button>
        ${c.statut === "expediee" ? `<a class="btn btn-outline btn-sm" href="${echapperHTML(mailtoExpedition(c))}">Prévenir la cliente par e-mail</a>` : ""}
        <button type="button" class="btn btn-outline btn-sm" data-copier-avis="${id}">Copier le lien d'avis</button>
        <button type="button" class="btn btn-outline btn-sm btn-danger-outline" data-rembourser="${id}">Annuler et rembourser</button>
      </div>
      <p class="form-note" data-message-suivi style="display:none;"></p>` : ""}
      <p class="form-note" data-message-remboursement style="display:none;"></p>
      <p class="form-note">Référence : ${id}</p>
    </details>`;
  }).join("");

  listeCommandesEl.querySelectorAll("[data-enregistrer-suivi]").forEach((btn) => {
    btn.addEventListener("click", () => enregistrerSuivi(btn.dataset.enregistrerSuivi, btn));
  });
  listeCommandesEl.querySelectorAll("[data-rembourser]").forEach((btn) => {
    btn.addEventListener("click", () => rembourserCommande(btn.dataset.rembourser, btn));
  });
  listeCommandesEl.querySelectorAll("[data-remettre-stock]").forEach((btn) => {
    btn.addEventListener("click", () => remettreEnStock(btn.dataset.remettreStock, btn));
  });
  listeCommandesEl.querySelectorAll("[data-copier-avis]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const c = commandesAdmin.find((x) => x.id === btn.dataset.copierAvis);
      if (!c) return;
      try {
        await navigator.clipboard.writeText(lienAvis(c));
        btn.textContent = "Lien copié ✓";
      } catch (e) {
        prompt("Lien d'avis à envoyer à la cliente :", lienAvis(c));
      }
    });
  });
}

/* ---------- Commandes : remboursements ---------- */
function blocRemboursement(c) {
  const id = echapperHTML(c.id);
  const montant = Number(c.rembourse) || 0;
  let html = "";
  if (montant > 0) {
    const quand = c.rembourse_le ? ` le ${new Date(c.rembourse_le).toLocaleDateString("fr-FR")}` : "";
    const partiel = c.statut !== "remboursee";
    html += `<p class="form-note" style="font-weight:600;">${partiel ? "Remboursé partiellement" : "Remboursée"} : ${formaterPrix(montant)}${quand}.</p>`;
  }
  if (c.statut === "remboursee") {
    html += c.stock_remis
      ? `<p class="form-note">Les pièces ont été remises en stock ✓</p>`
      : `<p class="form-note">Les pièces n'ont pas été remises en stock (commande déjà expédiée, ou pièce déjà vendue). Quand vous récupérez la pièce en bon état, cliquez sur le bouton ci-dessous.</p>
         <div class="admin-actions"><button type="button" class="btn btn-outline btn-sm" data-remettre-stock="${id}">Remettre en stock</button></div>`;
  }
  return html;
}

function messageCommande(id, texte, ok) {
  const bloc = listeCommandesEl.querySelector(`[data-commande="${CSS.escape(id)}"]`);
  if (!bloc) return;
  bloc.open = true;
  const msg = bloc.querySelector("[data-message-remboursement]");
  if (!msg) return;
  msg.textContent = texte;
  msg.style.color = ok ? "var(--success)" : "var(--danger)";
  msg.style.display = "block";
}

async function rembourserCommande(id, bouton) {
  const c = commandesAdmin.find((x) => x.id === id);
  if (!c) return;
  const reste = Math.round((Number(c.total) - (Number(c.rembourse) || 0)) * 100) / 100;
  const etape = c.statut === "expediee"
    ? "\n\nCette commande est déjà expédiée : les pièces ne seront pas remises en stock automatiquement (bouton « Remettre en stock » à réception du retour)."
    : "\n\nLes pièces seront remises en vente automatiquement.";
  if (!confirm(`Rembourser ${formaterPrix(reste)} à ${c.nom_client} et annuler la commande ?\n\nLa cliente recevra un e-mail de confirmation. Cette action ne peut pas être annulée.${etape}`)) return;

  bouton.disabled = true;
  bouton.textContent = "Remboursement en cours…";
  const { data, error } = await supabaseClient.functions.invoke("rembourser-commande", { body: { id } });
  if (error || !data?.rembourse) {
    let texte = "Le remboursement n'a pas pu être fait. Réessayez, ou remboursez depuis Stripe.";
    try {
      const corps = await error?.context?.json?.();
      if (corps?.erreur) texte = corps.erreur;
    } catch (e) { /* message par défaut */ }
    bouton.disabled = false;
    bouton.textContent = "Annuler et rembourser";
    messageCommande(id, texte, false);
    return;
  }
  commandesGardeesVisibles.add(id);
  await chargerCommandes();
  if (typeof chargerListeAdmin === "function") chargerListeAdmin();
  const morceaux = ["Commande remboursée."];
  if (data.stock_remis) morceaux.push("Les pièces sont de nouveau en vente.");
  morceaux.push(data.email === false
    ? "Attention : l'e-mail à la cliente n'est pas parti, prévenez-la vous-même."
    : "La cliente a reçu un e-mail de confirmation.");
  messageCommande(id, morceaux.join(" "), data.email !== false);
}

async function remettreEnStock(id, bouton) {
  if (!confirm("Remettre les pièces de cette commande en stock ? Elles redeviendront disponibles à la vente.")) return;
  bouton.disabled = true;
  const { error } = await supabaseClient.rpc("remettre_stock_commande", { p_commande: id });
  if (error) {
    console.error("Remise en stock impossible :", error);
    bouton.disabled = false;
    messageCommande(id, "La remise en stock a échoué, merci de réessayer.", false);
    return;
  }
  commandesGardeesVisibles.add(id);
  await chargerCommandes();
  if (typeof chargerListeAdmin === "function") chargerListeAdmin();
  messageCommande(id, "Les pièces sont de nouveau en vente.", true);
}

async function enregistrerSuivi(id, bouton) {
  const bloc = listeCommandesEl.querySelector(`[data-commande="${CSS.escape(id)}"]`);
  const message = bloc.querySelector("[data-message-suivi]");
  const valeurs = {
    statut: bloc.querySelector('[data-champ="statut"]').value,
    transporteur: bloc.querySelector('[data-champ="transporteur"]').value.trim() || null,
    numero_suivi: bloc.querySelector('[data-champ="numero_suivi"]').value.trim() || null,
  };
  bouton.disabled = true;
  const { error } = await supabaseClient.from("commandes").update(valeurs).eq("id", id);
  bouton.disabled = false;
  if (error) {
    console.error("Suivi non enregistré :", error);
    message.textContent = "L'enregistrement a échoué, merci de réessayer.";
    message.style.color = "var(--danger)";
    message.style.display = "block";
    return;
  }
  commandesGardeesVisibles.add(id);
  await chargerCommandes();
  const nouveau = listeCommandesEl.querySelector(`[data-commande="${CSS.escape(id)}"]`);
  if (nouveau) {
    nouveau.open = true;
    const msg = nouveau.querySelector("[data-message-suivi]");
    if (msg) {
      msg.textContent = valeurs.statut === "expediee"
        ? "Enregistré. Cliquez sur « Prévenir la cliente par e-mail » pour lui envoyer le suivi et le lien d'avis."
        : "Enregistré.";
      msg.style.color = "var(--success)";
      msg.style.display = "block";
    }
  }
}

document.getElementById("filtre-commandes")?.addEventListener("change", () => {
  commandesGardeesVisibles.clear();
  afficherCommandes();
});

/* ---------- Avis clients : modération ---------- */
async function chargerAvisAdmin() {
  if (!listeAvisEl) return;
  const { data, error } = await supabaseClient
    .from("avis")
    .select("id, produit_slug, nom, note, commentaire, statut, created_at")
    .order("statut", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Erreur de chargement des avis :", error);
    listeAvisEl.innerHTML = `<p class="form-note" style="color:var(--danger);">Impossible de charger les avis.</p>`;
    return;
  }
  if (!Array.isArray(data) || data.length === 0) {
    listeAvisEl.innerHTML = `<p>Aucun avis pour le moment. Les clientes reçoivent le lien d'avis dans l'e-mail d'expédition.</p>`;
    return;
  }
  const nomProduit = (slug) => produitsAdmin.find((p) => p.slug === slug)?.nom || slug;
  listeAvisEl.innerHTML = data.map((a) => `
    <div class="admin-item">
      <div><span class="etoiles" aria-label="${Number(a.note)} sur 5">${"★".repeat(a.note)}${"☆".repeat(5 - a.note)}</span>
        — <strong>${echapperHTML(a.nom)}</strong> sur ${echapperHTML(nomProduit(a.produit_slug))}
        — <span class="admin-statut ${a.statut === "publie" ? "admin-statut-payee" : ""}">${a.statut === "publie" ? "Publié" : "À valider"}</span></div>
      ${a.commentaire ? `<p style="white-space:pre-wrap;">${echapperHTML(a.commentaire)}</p>` : ""}
      <div class="admin-actions" style="margin-top:8px;">
        ${a.statut === "publie"
          ? `<button type="button" class="btn btn-outline btn-sm" data-avis-statut="en_attente" data-avis="${echapperHTML(a.id)}">Retirer du site</button>`
          : `<button type="button" class="btn btn-primary btn-sm" data-avis-statut="publie" data-avis="${echapperHTML(a.id)}">Publier</button>`}
        <button type="button" class="btn btn-supprimer btn-sm" data-avis-supprimer="${echapperHTML(a.id)}">Supprimer</button>
      </div>
    </div>`).join("");

  listeAvisEl.querySelectorAll("[data-avis-statut]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const { error } = await supabaseClient.from("avis").update({ statut: btn.dataset.avisStatut }).eq("id", btn.dataset.avis);
      if (error) alert("La modification a échoué, merci de réessayer.");
      chargerAvisAdmin();
    });
  });
  listeAvisEl.querySelectorAll("[data-avis-supprimer]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Supprimer définitivement cet avis ?")) return;
      const { error } = await supabaseClient.from("avis").delete().eq("id", btn.dataset.avisSupprimer);
      if (error) alert("La suppression a échoué, merci de réessayer.");
      chargerAvisAdmin();
    });
  });
}

/* ---------- Statistiques de visite ---------- */
const LIBELLES_PAGES = {
  index: "Accueil", boutique: "Boutique", produit: "Fiches produits", panier: "Panier",
  contact: "Contact", cgv: "CGV", "mentions-legales": "Mentions légales", avis: "Avis", 404: "Page introuvable", atelier: "L'atelier",
};

function barres(lignes, libelle) {
  const max = Math.max(1, ...lignes.map((l) => l.n));
  return `<ul class="stats-barres">${lignes.map((l) => `
    <li><span class="stats-libelle">${echapperHTML(libelle(l))}</span>
      <span class="stats-barre"><span style="width:${(l.n / max) * 100}%"></span></span>
      <span class="stats-valeur">${l.n}</span></li>`).join("")}</ul>`;
}

async function chargerStats() {
  if (!statsEl) return;
  const jours = parseInt(document.getElementById("stats-periode")?.value || "30", 10);
  const { data, error } = await supabaseClient.rpc("stats_visites", { p_jours: jours });
  if (error || !data) {
    console.error("Statistiques indisponibles :", error);
    statsEl.innerHTML = `<p class="form-note" style="color:var(--danger);">Statistiques indisponibles.</p>`;
    return;
  }
  if (!data.total) {
    statsEl.innerHTML = `<p>Aucune visite enregistrée sur cette période.</p>`;
    return;
  }
  // Une ligne par jour, y compris les jours sans visite
  const parJour = new Map(data.par_jour.map((d) => [d.jour, d.n]));
  const jourList = [];
  for (let i = jours - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const cle = d.toLocaleDateString("sv-SE"); // AAAA-MM-JJ
    jourList.push({ jour: cle, n: parJour.get(cle) || 0 });
  }
  const maxJour = Math.max(1, ...jourList.map((d) => d.n));
  const nomProduit = (slug) => produitsAdmin.find((p) => p.slug === slug)?.nom || slug;

  statsEl.innerHTML = `
    <p class="stats-total"><strong>${data.total}</strong> pages vues sur ${jours} jours
      (${(data.total / jours).toFixed(1).replace(".", ",")} par jour en moyenne)</p>
    <div class="stats-jours" role="img" aria-label="Pages vues par jour">
      ${jourList.map((d) => `<span title="${new Date(`${d.jour}T12:00:00`).toLocaleDateString("fr-FR")} : ${d.n}" style="height:${Math.max(2, (d.n / maxJour) * 100)}%"></span>`).join("")}
    </div>
    <div class="stats-grille">
      <div><h3>Pages</h3>${barres(data.pages, (l) => LIBELLES_PAGES[l.page] || l.page)}</div>
      <div><h3>Pièces les plus vues</h3>${data.produits.length ? barres(data.produits, (l) => nomProduit(l.produit)) : "<p class='form-note'>Aucune</p>"}</div>
      <div><h3>Provenance</h3>${data.sources.length ? barres(data.sources, (l) => l.source) : "<p class='form-note'>Accès direct uniquement</p>"}</div>
    </div>`;
}

document.getElementById("stats-periode")?.addEventListener("change", chargerStats);

/* ---------- Exports CSV (sauvegarde) ---------- */
function versCSV(lignes, colonnes) {
  const cellule = (v) => {
    let t = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    const premier = t.charCodeAt(0);
    if ("=+-@".includes(t.charAt(0)) || premier === 9 || premier === 13) t = "'" + t; // empêche l'exécution de formules dans Excel
    return `"${t.replace(/"/g, '""')}"`;
  };
  return String.fromCharCode(0xfeff) + [colonnes.join(";"), ...lignes.map((l) => colonnes.map((c) => cellule(l[c])).join(";"))].join("\r\n");
}

function telecharger(nom, contenu) {
  const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exporter(type, bouton) {
  const date = new Date().toISOString().slice(0, 10);
  bouton.disabled = true;
  try {
    if (type === "commandes") {
      const { data, error } = await supabaseClient
        .from("commandes")
        .select("id, created_at, statut, paye_le, nom_client, email_client, adresse, sous_total, mode_livraison, livraison, remise, total, rembourse, rembourse_le, transporteur, numero_suivi, expedie_le, commande_lignes(nom_produit, quantite, prix_unitaire)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const lignes = data.map((c) => ({
        ...c,
        articles: (c.commande_lignes || []).map((l) => `${l.nom_produit} x${l.quantite} (${l.prix_unitaire} €)`).join(" | "),
      }));
      telecharger(`commandes-${date}.csv`, versCSV(lignes, ["id", "created_at", "statut", "paye_le", "nom_client", "email_client", "adresse", "articles", "sous_total", "mode_livraison", "livraison", "remise", "total", "rembourse", "rembourse_le", "transporteur", "numero_suivi", "expedie_le"]));
    } else if (type === "produits") {
      const { data, error } = await supabaseClient.from("produits").select("*").order("nom");
      if (error) throw error;
      telecharger(`produits-${date}.csv`, versCSV(data, ["slug", "nom", "categorie", "prix", "stock", "tag", "favori", "description", "details", "image_url", "images", "created_at"]));
    } else if (type === "messages") {
      const { data, error } = await supabaseClient.from("messages_contact").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      telecharger(`messages-${date}.csv`, versCSV(data, ["created_at", "nom", "email", "sujet", "message"]));
    } else if (type === "avis") {
      const { data, error } = await supabaseClient.from("avis").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      telecharger(`avis-${date}.csv`, versCSV(data, ["created_at", "produit_slug", "nom", "note", "commentaire", "statut"]));
    } else if (type === "newsletter") {
      const { data, error } = await supabaseClient.from("newsletter").select("email, consentement_le").order("consentement_le");
      if (error) throw error;
      telecharger(`newsletter-${date}.csv`, versCSV(data, ["email", "consentement_le"]));
    }
  } catch (e) {
    console.error("Export impossible :", e);
    alert("L'export a échoué, merci de réessayer.");
  } finally {
    bouton.disabled = false;
  }
}

document.querySelectorAll("[data-export]").forEach((btn) => {
  btn.addEventListener("click", () => exporter(btn.dataset.export, btn));
});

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

/* ---------- Newsletter : nombre d'inscrits et désinscription manuelle ---------- */
async function chargerNewsletter() {
  const el = document.getElementById("newsletter-admin");
  if (!el) return;
  const { count, error } = await supabaseClient.from("newsletter").select("id", { count: "exact", head: true });
  const n = count || 0;
  el.textContent = error ? "Nombre d'inscrits indisponible." : `${n} personne${n > 1 ? "s" : ""} inscrite${n > 1 ? "s" : ""}.`;
}

document.getElementById("newsletter-desinscrire")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const champ = document.getElementById("newsletter-desinscrire-email");
  const email = champ.value.trim().toLowerCase();
  if (!email) return;
  const { data, error } = await supabaseClient.from("newsletter").delete().eq("email", email).select("id");
  alert(error ? "La désinscription a échoué, merci de réessayer." : data.length ? "Adresse retirée de la liste." : "Cette adresse n'est pas inscrite.");
  champ.value = "";
  chargerNewsletter();
});

/* ---------- Newsletter mensuelle automatique (fonction newsletter-mensuelle) ---------- */
async function appelNewsletter(corps) {
  const { data, error } = await supabaseClient.functions.invoke("newsletter-mensuelle", { body: corps });
  if (error) {
    let message = "Opération impossible, merci de réessayer.";
    try {
      const detail = error.context ? await error.context.json() : null;
      if (detail && detail.erreur) message = detail.erreur;
    } catch (e) {}
    throw new Error(message);
  }
  return data;
}

async function chargerApercuNewsletter() {
  const el = document.getElementById("newsletter-auto");
  if (!el) return;
  try {
    const a = await appelNewsletter({ action: "apercu" });
    const date = (d) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    const lignes = [];
    if (!a.emails_actifs) lignes.push("⚠ L'envoi des e-mails par le serveur n'est pas activé : aucune lettre ne partira.");
    lignes.push(
      a.produits.length
        ? `Prochaine lettre le ${date(a.prochain)} vers 9 h avec ${a.produits.length} nouveauté${a.produits.length > 1 ? "s" : ""} : ${a.produits.map((p) => p.nom).join(", ")}.`
        : `Prochaine lettre le ${date(a.prochain)} vers 9 h, seulement si vous ajoutez des pièces d'ici là (aucune nouveauté depuis le ${date(a.depuis)}).`,
    );
    if (a.abonnes > 150) lignes.push(`⚠ ${a.abonnes} inscrits : l'offre gratuite d'EmailJS (200 e-mails par mois, commandes comprises) risque de ne pas suffire.`);
    const dernier = (a.envois || []).find((e) => e.nb_envoyes > 0);
    if (dernier) lignes.push(`Dernière lettre : ${date(dernier.cree_le)}, envoyée à ${dernier.nb_envoyes} personne${dernier.nb_envoyes > 1 ? "s" : ""}${dernier.statut === "en_cours" ? " (envoi en cours)" : ""}.`);
    el.innerHTML = lignes.map((l) => `<span style="display:block;">${echapperHTML(l)}</span>`).join("");
  } catch (e) {
    el.textContent = `Aperçu indisponible : ${e.message}`;
  }
}

document.getElementById("btn-newsletter-test")?.addEventListener("click", async (e) => {
  const bouton = e.currentTarget;
  bouton.disabled = true;
  try {
    const r = await appelNewsletter({ action: "test" });
    alert(`Lettre de test envoyée à ${r.envoye_a}.${r.exemple ? "\nAucune nouveauté pour l'instant : l'exemple montre vos 3 dernières pièces." : ""}`);
  } catch (err) {
    alert(err.message);
  } finally {
    bouton.disabled = false;
  }
});

/* ---------- Codes promo (créés dans Stripe via la fonction sécurisée gerer-coupons) ---------- */
const listeCodesEl = document.getElementById("liste-codes");
const codeForm = document.getElementById("code-form");

async function appelCoupons(corps) {
  const { data, error } = await supabaseClient.functions.invoke("gerer-coupons", { body: corps });
  if (error) {
    let message = "Opération impossible, merci de réessayer.";
    try {
      const detail = error.context ? await error.context.json() : null;
      if (detail && detail.erreur) message = detail.erreur;
    } catch (e) {}
    throw new Error(message);
  }
  return data;
}

function libelleReduction(c) {
  return c.pourcentage !== null && c.pourcentage !== undefined
    ? `-${String(c.pourcentage).replace(".", ",")} %`
    : `-${formaterPrix(c.montant)}`;
}

function conditionsCode(c) {
  const morceaux = [];
  if (c.minimum) morceaux.push(`dès ${formaterPrix(c.minimum)} d'achat`);
  if (c.expire_le) morceaux.push(`jusqu'au ${new Date(c.expire_le * 1000).toLocaleDateString("fr-FR")}`);
  morceaux.push(c.max_utilisations
    ? `${c.utilisations} / ${c.max_utilisations} utilisation${c.max_utilisations > 1 ? "s" : ""}`
    : `${c.utilisations} utilisation${c.utilisations > 1 ? "s" : ""}`);
  return morceaux.join(" · ");
}

async function chargerCodes() {
  if (!listeCodesEl) return;
  listeCodesEl.innerHTML = "<p>Chargement...</p>";
  let data;
  try {
    data = await appelCoupons({ action: "lister" });
  } catch (e) {
    listeCodesEl.innerHTML = `<p class="form-note" style="color:#b3261e;">${echapperHTML(e.message)}</p>`;
    return;
  }
  const modeTest = document.getElementById("codes-mode-test");
  if (modeTest) modeTest.style.display = data.mode_test ? "block" : "none";

  const maintenant = Date.now() / 1000;
  const codes = (data.codes || []).map((c) => ({
    ...c,
    utilisable: c.actif && !(c.expire_le && c.expire_le < maintenant)
      && !(c.max_utilisations && c.utilisations >= c.max_utilisations),
  }));
  codes.sort((a, b) => (b.utilisable - a.utilisable) || (b.cree_le - a.cree_le));

  if (codes.length === 0) {
    listeCodesEl.innerHTML = "<p>Aucun code promo pour le moment.</p>";
    return;
  }
  listeCodesEl.innerHTML = `
    <div class="admin-table-wrap">
      <table class="cart-table">
        <thead><tr><th>Code</th><th>Réduction</th><th>Conditions</th><th>État</th><th></th></tr></thead>
        <tbody>
          ${codes.map((c) => `
            <tr>
              <td><strong>${echapperHTML(c.code)}</strong></td>
              <td>${echapperHTML(libelleReduction(c))}</td>
              <td>${echapperHTML(conditionsCode(c))}</td>
              <td><span class="admin-statut ${c.utilisable ? "admin-statut-payee" : ""}">${c.utilisable ? "Actif" : c.actif ? "Terminé" : "Désactivé"}</span></td>
              <td>${c.actif ? `<button type="button" class="btn btn-supprimer btn-sm" data-desactiver-code="${echapperHTML(c.id)}" data-code="${echapperHTML(c.code)}">Désactiver</button>` : ""}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

document.getElementById("code-type")?.addEventListener("change", (e) => {
  const unite = document.getElementById("code-valeur-unite");
  const valeur = document.getElementById("code-valeur");
  const pourcent = e.target.value === "pourcentage";
  if (unite) unite.textContent = pourcent ? "(%)" : "(€)";
  valeur.min = pourcent ? "1" : "0.5";
  valeur.max = pourcent ? "100" : "1000";
  valeur.step = pourcent ? "1" : "0.01";
  valeur.placeholder = pourcent ? "Ex : 10" : "Ex : 5";
});

document.getElementById("code-nom")?.addEventListener("input", (e) => {
  const propre = e.target.value.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z0-9_-]/g, "");
  if (propre !== e.target.value) e.target.value = propre;
});

codeForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const erreurEl = document.getElementById("code-form-erreur");
  const bouton = codeForm.querySelector("button[type='submit']");
  erreurEl.style.display = "none";
  bouton.disabled = true;
  try {
    await appelCoupons({
      action: "creer",
      code: document.getElementById("code-nom").value.trim(),
      type: document.getElementById("code-type").value,
      valeur: document.getElementById("code-valeur").value,
      minimum: document.getElementById("code-minimum").value,
      expire_le: document.getElementById("code-fin").value,
      max_utilisations: document.getElementById("code-max").value,
    });
    codeForm.reset();
    document.getElementById("code-type").dispatchEvent(new Event("change"));
    erreurEl.style.color = "#2e6b3f";
    erreurEl.textContent = "Code créé : il est utilisable tout de suite sur la page de paiement.";
    erreurEl.style.display = "block";
    chargerCodes();
  } catch (err) {
    erreurEl.style.color = "#b3261e";
    erreurEl.textContent = err.message;
    erreurEl.style.display = "block";
  } finally {
    bouton.disabled = false;
  }
});

listeCodesEl?.addEventListener("click", async (e) => {
  const bouton = e.target.closest("[data-desactiver-code]");
  if (!bouton) return;
  if (!confirm(`Désactiver le code ${bouton.dataset.code} ? Il ne pourra plus être utilisé (action définitive).`)) return;
  bouton.disabled = true;
  try {
    await appelCoupons({ action: "desactiver", id: bouton.dataset.desactiverCode });
    chargerCodes();
  } catch (err) {
    alert(err.message);
    bouton.disabled = false;
  }
});

/* ---------- Livraison : réglages communs au panier et au paiement Stripe ---------- */
const livraisonForm = document.getElementById("livraison-form");

function messageCarte(id, texte, ok) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = texte;
  el.style.color = ok ? "var(--success)" : "var(--danger)";
  el.style.display = texte ? "block" : "none";
}

async function chargerReglagesLivraison() {
  if (!livraisonForm) return;
  const { data, error } = await supabaseClient
    .from("reglages_boutique")
    .select("livraison_frais, livraison_offerte_des, main_propre, main_propre_libelle")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) {
    console.error("Réglages de livraison illisibles :", error);
    messageCarte("livraison-message", "Impossible de lire les réglages de livraison.", false);
    return;
  }
  document.getElementById("livraison-frais").value = Number(data.livraison_frais).toFixed(2);
  document.getElementById("livraison-seuil").value = data.livraison_offerte_des === null ? "" : Number(data.livraison_offerte_des).toFixed(2);
  document.getElementById("livraison-main-propre").checked = data.main_propre;
  document.getElementById("livraison-main-propre-libelle").value = data.main_propre_libelle;
}

livraisonForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const frais = Math.round(parseFloat(document.getElementById("livraison-frais").value) * 100) / 100;
  const seuilSaisi = document.getElementById("livraison-seuil").value.trim();
  const seuil = seuilSaisi === "" ? null : Math.round(parseFloat(seuilSaisi) * 100) / 100;
  const libelle = document.getElementById("livraison-main-propre-libelle").value.trim();
  if (!Number.isFinite(frais) || frais < 0 || frais > 100) {
    messageCarte("livraison-message", "Les frais de livraison doivent être compris entre 0 et 100 €.", false);
    return;
  }
  if (seuil !== null && (!Number.isFinite(seuil) || seuil <= 0)) {
    messageCarte("livraison-message", "Le montant de livraison offerte doit être positif (ou laissé vide).", false);
    return;
  }
  if (libelle.length < 3) {
    messageCarte("livraison-message", "Indiquez le nom affiché pour la remise en main propre.", false);
    return;
  }
  const bouton = livraisonForm.querySelector("button[type='submit']");
  bouton.disabled = true;
  const { error } = await supabaseClient
    .from("reglages_boutique")
    .update({
      livraison_frais: frais,
      livraison_offerte_des: seuil,
      main_propre: document.getElementById("livraison-main-propre").checked,
      main_propre_libelle: libelle,
      maj_le: new Date().toISOString(),
    })
    .eq("id", 1);
  bouton.disabled = false;
  if (error) {
    console.error("Réglages de livraison non enregistrés :", error);
    messageCarte("livraison-message", "L'enregistrement a échoué, merci de réessayer.", false);
    return;
  }
  messageCarte("livraison-message", "Réglages enregistrés ✓ Ils s'appliquent tout de suite au panier et au paiement.", true);
});

/* ---------- Catégories (boutique, fiches, newsletter) ---------- */
const listeCategoriesEl = document.getElementById("liste-categories");
const categorieForm = document.getElementById("categorie-form");
let categoriesAdmin = []; // [{ slug, nom, ordre }]

/** Remplit la liste déroulante du formulaire produit (en gardant la valeur choisie). */
function remplirSelectCategories(valeur) {
  const select = document.getElementById("produit-categorie-input");
  if (!select || !categoriesAdmin.length) return;
  const choisie = valeur ?? select.value;
  select.textContent = "";
  for (const c of categoriesAdmin) select.add(new Option(c.nom, c.slug));
  if (choisie && categoriesAdmin.some((c) => c.slug === choisie)) select.value = choisie;
}

async function chargerCategoriesAdmin() {
  if (!listeCategoriesEl) return;
  const { data, error } = await supabaseClient.from("categories").select("slug, nom, ordre").order("ordre").order("nom");
  if (error) {
    console.error("Catégories illisibles :", error);
    listeCategoriesEl.innerHTML = `<p class="form-note" style="color:var(--danger);">Impossible de charger les catégories.</p>`;
    return;
  }
  categoriesAdmin = data || [];
  // Même liste pour les libellés affichés partout dans l'admin
  CATEGORIES = Object.fromEntries(categoriesAdmin.map((c) => [c.slug, c.nom]));
  remplirSelectCategories();
  afficherCategoriesAdmin();
}

function afficherCategoriesAdmin() {
  if (!categoriesAdmin.length) {
    listeCategoriesEl.innerHTML = "<p>Aucune catégorie : ajoutez-en une pour pouvoir créer des produits.</p>";
    return;
  }
  const nbProduits = (slug) => produitsAdmin.filter((p) => p.categorie === slug).length;
  listeCategoriesEl.innerHTML = `
    <div class="admin-table-wrap">
      <table class="cart-table">
        <thead><tr><th>Nom affiché</th><th>Ordre</th><th>Produits</th><th></th></tr></thead>
        <tbody>
          ${categoriesAdmin.map((c, i) => {
            const slug = echapperHTML(c.slug);
            const n = nbProduits(c.slug);
            return `
            <tr data-categorie="${slug}">
              <td><label class="sr-only" for="cat-nom-${i}">Nom de la catégorie</label>
                <input type="text" id="cat-nom-${i}" data-cat-nom maxlength="60" value="${echapperHTML(c.nom)}" style="width:100%; min-width:140px; padding:6px 8px;"></td>
              <td><label class="sr-only" for="cat-ordre-${i}">Ordre d'affichage</label>
                <input type="number" id="cat-ordre-${i}" data-cat-ordre min="0" max="1000" step="1" value="${Number(c.ordre)}" style="width:72px; padding:6px 8px;"></td>
              <td>${n}</td>
              <td class="admin-actions">
                <button type="button" class="btn btn-outline btn-sm" data-cat-enregistrer>Enregistrer</button>
                ${n ? "" : `<button type="button" class="btn btn-supprimer btn-sm" data-cat-supprimer>Supprimer</button>`}
              </td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
    <p class="form-note">L'ordre choisit la position du bouton dans la boutique (le plus petit en premier).</p>`;
}

listeCategoriesEl?.addEventListener("click", async (e) => {
  const ligne = e.target.closest("[data-categorie]");
  if (!ligne) return;
  const slug = ligne.dataset.categorie;
  const bouton = e.target.closest("button");
  if (!bouton) return;

  if (bouton.matches("[data-cat-enregistrer]")) {
    const nom = ligne.querySelector("[data-cat-nom]").value.trim();
    const ordre = parseInt(ligne.querySelector("[data-cat-ordre]").value, 10);
    if (!nom) {
      messageCarte("categorie-message", "Le nom de la catégorie ne peut pas être vide.", false);
      return;
    }
    bouton.disabled = true;
    const { error } = await supabaseClient
      .from("categories")
      .update({ nom, ordre: Number.isFinite(ordre) ? Math.min(1000, Math.max(0, ordre)) : 0 })
      .eq("slug", slug);
    bouton.disabled = false;
    if (error) {
      console.error("Catégorie non enregistrée :", error);
      messageCarte("categorie-message", "L'enregistrement a échoué, merci de réessayer.", false);
      return;
    }
    messageCarte("categorie-message", `Catégorie « ${nom} » enregistrée ✓`, true);
    await chargerCategoriesAdmin();
    afficherListeAdmin(produitsAdmin);
  } else if (bouton.matches("[data-cat-supprimer]")) {
    const c = categoriesAdmin.find((x) => x.slug === slug);
    if (!confirm(`Supprimer la catégorie « ${c ? c.nom : slug} » ?`)) return;
    bouton.disabled = true;
    const { error } = await supabaseClient.from("categories").delete().eq("slug", slug);
    if (error) {
      bouton.disabled = false;
      console.error("Catégorie non supprimée :", error);
      messageCarte("categorie-message", error.code === "23503"
        ? "Cette catégorie contient encore des produits : changez-les de catégorie avant de la supprimer."
        : "La suppression a échoué, merci de réessayer.", false);
      return;
    }
    messageCarte("categorie-message", "Catégorie supprimée ✓", true);
    chargerCategoriesAdmin();
  }
});

categorieForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const champ = document.getElementById("categorie-nom");
  const nom = champ.value.trim();
  const slug = genererSlug(nom).slice(0, 60).replace(/-$/, "");
  if (!nom || !slug) {
    messageCarte("categorie-message", "Indiquez un nom avec au moins une lettre ou un chiffre.", false);
    return;
  }
  if (categoriesAdmin.some((c) => c.slug === slug)) {
    messageCarte("categorie-message", "Une catégorie porte déjà ce nom.", false);
    return;
  }
  const bouton = categorieForm.querySelector("button[type='submit']");
  bouton.disabled = true;
  const ordre = Math.min(1000, Math.max(0, ...categoriesAdmin.map((c) => Number(c.ordre) || 0)) + 1);
  const { error } = await supabaseClient.from("categories").insert({ slug, nom, ordre });
  bouton.disabled = false;
  if (error) {
    console.error("Catégorie non créée :", error);
    messageCarte("categorie-message", error.code === "23505" ? "Une catégorie porte déjà ce nom." : "La création a échoué, merci de réessayer.", false);
    return;
  }
  champ.value = "";
  messageCarte("categorie-message", `Catégorie « ${nom} » ajoutée ✓ Elle apparaît dans la boutique dès qu'elle contient un produit.`, true);
  chargerCategoriesAdmin();
});

/* ---------- Publication du site (fonction publier-site → workflow GitHub « Publier le site ») ---------- */
const publicationEtatEl = document.getElementById("publication-etat");
const publicationErreurEl = document.getElementById("publication-erreur");
const boutonPublier = document.getElementById("btn-publier");
let minuteurPublication = null;
let etatPublicationEnCours = false;

const heure = (d) => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const jourEtHeure = (d) => {
  const date = new Date(d);
  const aujourdhui = date.toDateString() === new Date().toDateString();
  return aujourdhui ? `aujourd'hui à ${heure(date)}` : `le ${date.toLocaleDateString("fr-FR")} à ${heure(date)}`;
};

async function lireErreurFonction(error, defaut) {
  try {
    const corps = await error?.context?.json?.();
    if (corps?.erreur) return corps.erreur;
  } catch (e) { /* message par défaut */ }
  return defaut;
}

function afficherErreurPublication(texte) {
  if (!publicationErreurEl) return;
  publicationErreurEl.textContent = texte || "";
  publicationErreurEl.style.display = texte ? "block" : "none";
}

async function chargerEtatPublication() {
  if (!publicationEtatEl || etatPublicationEnCours) return;
  etatPublicationEnCours = true;
  clearTimeout(minuteurPublication);
  try {
    const { data, error } = await supabaseClient.functions.invoke("publier-site", { body: { action: "etat" } });
    if (error) {
      publicationEtatEl.textContent = "État de la publication indisponible pour le moment.";
      afficherErreurPublication(await lireErreurFonction(error, ""));
      return;
    }
    const pub = data.publication;
    const suivi = data.suivi || {};
    const enCours = pub && pub.statut !== "completed";
    const lignes = [];
    if (enCours) {
      lignes.push(`Publication en cours (lancée à ${heure(pub.debut)}) : le site sera à jour dans une minute ou deux.`);
    } else if (pub && pub.resultat === "success") {
      lignes.push(`Dernière publication réussie ${jourEtHeure(pub.fin)}.`);
    } else if (pub) {
      lignes.push(`La dernière publication (${jourEtHeure(pub.fin)}) n'a pas abouti. Cliquez sur « Publier les changements » pour réessayer.`);
    }
    const modif = suivi.derniere_modif ? new Date(suivi.derniere_modif) : null;
    const demande = suivi.derniere_demande ? new Date(suivi.derniere_demande) : null;
    if (modif && (!demande || modif > demande)) {
      const prevue = new Date(modif.getTime() + 10 * 60 * 1000);
      lignes.push(`Vous avez fait des modifications depuis : publication automatique prévue vers ${heure(prevue)}.`);
    } else if (!enCours && pub && pub.resultat === "success") {
      lignes.push("Le site est à jour.");
    }
    publicationEtatEl.textContent = lignes.join(" ") || "Aucune publication pour le moment.";
    afficherErreurPublication(suivi.derniere_erreur || "");
    if (enCours) minuteurPublication = setTimeout(chargerEtatPublication, 15000);
  } finally {
    etatPublicationEnCours = false;
  }
}

boutonPublier?.addEventListener("click", async () => {
  boutonPublier.disabled = true;
  boutonPublier.textContent = "Lancement…";
  const { error } = await supabaseClient.functions.invoke("publier-site", { body: { action: "publier" } });
  boutonPublier.disabled = false;
  boutonPublier.textContent = "Publier les changements";
  if (error) {
    afficherErreurPublication(await lireErreurFonction(error, "La publication n'a pas pu être lancée, réessayez dans quelques minutes."));
    return;
  }
  afficherErreurPublication("");
  publicationEtatEl.textContent = "Publication lancée : le site sera à jour dans une minute ou deux.";
  clearTimeout(minuteurPublication);
  minuteurPublication = setTimeout(chargerEtatPublication, 8000); // le temps que GitHub démarre
});
