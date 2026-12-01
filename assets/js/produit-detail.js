/**
 * produit-detail.js
 * Utilisé uniquement par produit.html.
 * Lit l'id du produit dans l'URL (?id=collier-aurore) et remplit la page
 * une fois que le catalogue a été chargé depuis Supabase :
 *  - fiche, stock et quantité ;
 *  - référencement : titre, description, lien canonique, aperçu de partage,
 *    données structurées Google (Product, prix, disponibilité, note moyenne) ;
 *  - avis clients publiés.
 */

function afficherProduitIntrouvable() {
  document.title = "Produit introuvable — Histoire et bijoux";
  definirMeta("name", "robots", "noindex");
  document.getElementById("fil-ariane-nom").textContent = "Produit introuvable";
  document.getElementById("produit-nom").textContent = "Produit introuvable";
  document.getElementById("produit-description").textContent = PRODUITS_ERREUR
    ? "La boutique est momentanément indisponible, merci de réessayer plus tard."
    : "Cette pièce n'existe pas ou n'est plus disponible. Découvrez le reste de la collection dans la boutique.";
  document.querySelector(".qty-row")?.remove();
  document.getElementById("related-grid")?.closest("section")?.remove();
  document.getElementById("avis-section")?.remove();
}

/** Photo principale puis photos supplémentaires (https uniquement, sans doublon). */
function photosProduit(produit) {
  const toutes = [produit.image_url, ...(Array.isArray(produit.images) ? produit.images : [])]
    .map(urlImageSure)
    .filter(Boolean);
  return [...new Set(toutes)];
}

/* ---------- Référencement ---------- */
function definirMeta(attribut, nom, contenu) {
  let el = document.head.querySelector(`meta[${attribut}="${nom}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attribut, nom);
    document.head.appendChild(el);
  }
  el.setAttribute("content", contenu);
}

function resumer(texte, max = 155) {
  const t = String(texte || "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : t;
}

function appliquerReferencement(produit, avis) {
  const urlPage = document.body.dataset.slug
    ? location.href.split(/[?#]/)[0] // page fixe produit-<slug>.html générée à la publication
    : new URL(lienProduit(produit.slug), location.href).href; // adresse de la page fixe une fois publiée
  const photos = photosProduit(produit);
  const image = photos[0] || "";
  const description = resumer(
    produit.description ||
      `${produit.nom} — ${libelleCategorie(produit.categorie).toLowerCase()} fait main à Pau par Histoire et bijoux.`
  );

  document.title = `${produit.nom} — ${libelleCategorie(produit.categorie)} faits main | Histoire et bijoux`;
  definirMeta("name", "description", description);
  definirMeta("property", "og:type", "product");
  definirMeta("property", "og:title", produit.nom);
  definirMeta("property", "og:description", description);
  definirMeta("property", "og:url", urlPage);
  if (image) definirMeta("property", "og:image", image);

  let canonique = document.head.querySelector('link[rel="canonical"]');
  if (!canonique) {
    canonique = document.createElement("link");
    canonique.rel = "canonical";
    document.head.appendChild(canonique);
  }
  canonique.href = urlPage;

  const donnees = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: produit.nom,
    description,
    sku: produit.slug,
    category: libelleCategorie(produit.categorie),
    brand: { "@type": "Brand", name: "Histoire et bijoux" },
    offers: {
      "@type": "Offer",
      url: urlPage,
      priceCurrency: "EUR",
      price: Number(produit.prix).toFixed(2),
      availability: stockDisponible(produit) === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      itemCondition: "https://schema.org/NewCondition",
    },
  };
  if (photos.length) donnees.image = photos;
  if (avis.length) {
    donnees.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: (avis.reduce((t, a) => t + a.note, 0) / avis.length).toFixed(1),
      reviewCount: avis.length,
    };
  }
  let script = document.getElementById("donnees-produit");
  if (!script) {
    script = document.createElement("script");
    script.type = "application/ld+json";
    script.id = "donnees-produit";
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(donnees);
}

/* ---------- Avis clients ---------- */
function etoiles(note) {
  const n = Math.round(note);
  return "★".repeat(n) + "☆".repeat(5 - n);
}

async function chargerAvis(slug) {
  try {
    const { data, error } = await supabaseClient
      .from("avis")
      .select("nom, note, commentaire, created_at")
      .eq("produit_slug", slug)
      .eq("statut", "publie")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.warn("Avis indisponibles :", e);
    return [];
  }
}

function afficherAvis(avis) {
  const resume = document.getElementById("avis-resume");
  const liste = document.getElementById("avis-liste");
  const lienNote = document.getElementById("avis-lien");
  if (!resume || !liste) return;

  if (avis.length === 0) {
    resume.innerHTML = `<p class="form-note" style="margin:0;">Pas encore d'avis sur cette pièce. Les avis sont déposés par les clientes après réception de leur commande.</p>`;
    liste.textContent = "";
    return;
  }

  const moyenne = avis.reduce((t, a) => t + a.note, 0) / avis.length;
  const moyenneTexte = moyenne.toFixed(1).replace(".", ",");
  resume.innerHTML = `
    <span class="moyenne">${moyenneTexte}</span>
    <span class="etoiles" aria-hidden="true">${etoiles(moyenne)}</span>
    <span>${avis.length} avis</span>`;
  resume.setAttribute("aria-label", `Note moyenne ${moyenneTexte} sur 5, ${avis.length} avis`);

  liste.innerHTML = avis.map((a) => `
    <li>
      <div><span class="etoiles" aria-label="${a.note} sur 5">${etoiles(a.note)}</span></div>
      <div><span class="avis-auteur">${echapperHTML(a.nom)}</span>
        <span class="avis-date">· ${new Date(a.created_at).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</span></div>
      ${a.commentaire ? `<p>${echapperHTML(a.commentaire)}</p>` : ""}
    </li>`).join("");

  if (lienNote) {
    lienNote.hidden = false;
    lienNote.textContent = `${etoiles(moyenne)} ${avis.length} avis`;
    lienNote.setAttribute("aria-label", `Voir les ${avis.length} avis, note moyenne ${moyenneTexte} sur 5`);
  }
}

/* ---------- Galerie photos et zoom ---------- */
function afficherGalerie(produit) {
  const conteneur = document.getElementById("produit-photo");
  const photos = photosProduit(produit);
  conteneur.textContent = "";
  if (!photos.length) {
    const span = document.createElement("span");
    span.textContent = produit.nom;
    conteneur.appendChild(span);
    return;
  }

  const principale = document.createElement("img");
  principale.src = photos[0];
  principale.alt = produit.nom;
  principale.decoding = "async";
  principale.className = "photo-principale";
  principale.tabIndex = 0;
  principale.setAttribute("role", "button");
  principale.setAttribute("aria-label", `Agrandir la photo de ${produit.nom}`);
  conteneur.appendChild(principale);

  // Zoom : la photo en grand (clic ou Échap pour fermer)
  const dialogue = document.createElement("dialog");
  dialogue.className = "zoom-dialog";
  dialogue.setAttribute("aria-label", `Photo de ${produit.nom}`);
  const grande = document.createElement("img");
  grande.alt = produit.nom;
  dialogue.appendChild(grande);
  document.body.appendChild(dialogue);
  dialogue.addEventListener("click", () => dialogue.close());
  const ouvrir = () => {
    grande.src = principale.src;
    if (typeof dialogue.showModal === "function") dialogue.showModal();
  };
  principale.addEventListener("click", ouvrir);
  principale.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      ouvrir();
    }
  });

  if (photos.length < 2) return;
  const miniatures = document.createElement("div");
  miniatures.className = "miniatures";
  miniatures.setAttribute("role", "group");
  miniatures.setAttribute("aria-label", "Autres photos");
  photos.forEach((url, i) => {
    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.setAttribute("aria-label", `Photo ${i + 1} sur ${photos.length}`);
    bouton.setAttribute("aria-pressed", i === 0 ? "true" : "false");
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.loading = "lazy";
    bouton.appendChild(img);
    bouton.addEventListener("click", () => {
      principale.src = url;
      miniatures.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === bouton ? "true" : "false"));
    });
    miniatures.appendChild(bouton);
  });
  conteneur.after(miniatures);
}

/* ---------- Page ---------- */
quandPret(async () => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id") || document.body.dataset.slug;
  const produit = id ? trouverProduit(id) : undefined;

  if (!produit) {
    afficherProduitIntrouvable();
    return;
  }

  appliquerReferencement(produit, []); // tout de suite, complété avec la note moyenne après chargement des avis
  document.getElementById("fil-ariane-nom").textContent = produit.nom;
  afficherGalerie(produit);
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

  // Stock
  const stock = stockDisponible(produit);
  const infoStock = document.getElementById("produit-stock");
  const boutonAjout = document.getElementById("add-to-cart-detail");
  const qtyInput = document.getElementById("qty-input");
  const max = Math.min(QUANTITE_MAX, stock);
  if (infoStock) {
    if (stock === 0) {
      infoStock.textContent = "Épuisé — contactez-moi pour une pièce similaire sur commande.";
      infoStock.className = "stock-info epuise";
    } else if (stock <= 3) {
      infoStock.textContent = `Plus que ${stock} exemplaire${stock > 1 ? "s" : ""} disponible${stock > 1 ? "s" : ""}.`;
      infoStock.className = "stock-info faible";
    } else if (Number.isFinite(stock)) {
      infoStock.textContent = "En stock, expédié sous quelques jours.";
      infoStock.className = "stock-info";
    } else {
      infoStock.textContent = "Réalisé à la commande.";
      infoStock.className = "stock-info";
    }
  }

  if (stock === 0) {
    boutonAjout.disabled = true;
    boutonAjout.textContent = "Épuisé";
    boutonAjout.removeAttribute("data-add-to-cart");
    document.querySelector(".qty-control")?.remove();
  } else {
    boutonAjout.dataset.addToCart = produit.slug;
    qtyInput.max = max;
    const borner = (v) => Math.max(1, Math.min(normaliserQuantite(v), max));
    document.getElementById("qty-moins").addEventListener("click", () => {
      qtyInput.value = borner(parseInt(qtyInput.value, 10) - 1);
    });
    document.getElementById("qty-plus").addEventListener("click", () => {
      qtyInput.value = borner(parseInt(qtyInput.value, 10) + 1);
    });
    qtyInput.addEventListener("change", () => {
      qtyInput.value = borner(qtyInput.value);
    });
  }

  // Produits liés : même catégorie, hors produit courant, disponibles en priorité
  const lies = PRODUITS
    .filter((p) => p.categorie === produit.categorie && p.id !== produit.id)
    .sort((a, b) => (stockDisponible(a) === 0) - (stockDisponible(b) === 0))
    .slice(0, 4);
  const grilleLies = document.getElementById("related-grid");
  if (grilleLies) {
    if (lies.length) afficherProduits(grilleLies, lies);
    else grilleLies.closest("section")?.remove();
  }

  const avis = await chargerAvis(produit.slug);
  afficherAvis(avis);
  appliquerReferencement(produit, avis);
});
