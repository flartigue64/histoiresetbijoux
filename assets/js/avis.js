/**
 * avis.js
 * Utilisé uniquement par avis.html?c=<lien personnel>.
 * Le lien est envoyé à la cliente avec l'avis d'expédition (bouton « Prévenir la cliente » de l'admin).
 * Seules les clientes ayant une commande payée peuvent noter, une fois par pièce achetée.
 * Les avis sont publiés après validation dans l'admin.
 */

const zoneAvis = document.getElementById("avis-zone");
const jeton = new URLSearchParams(location.search).get("c") || "";

function messageAvis(texte) {
  zoneAvis.innerHTML = `<p>${echapperHTML(texte)}</p><a href="boutique.html" class="btn btn-primary">Découvrir la boutique</a>`;
}

function formulaireAvis(produit, index) {
  const id = `avis-${index}`;
  const etoilesHTML = [1, 2, 3, 4, 5].map((n) => `
      <input type="radio" name="${id}-note" id="${id}-note-${n}" value="${n}" ${n === 5 ? "checked" : ""}>
      <label for="${id}-note-${n}" class="${n <= 5 ? "active" : ""}" title="${n} sur 5"><span aria-hidden="true">★</span><span class="sr-only">${n} étoile${n > 1 ? "s" : ""}</span></label>`).join("");
  return `
    <form class="form-grid avis-form" data-slug="${echapperHTML(produit.slug)}" style="margin-bottom:48px;">
      <h2 style="font-size:1.5rem;">${echapperHTML(produit.nom)}</h2>
      <fieldset class="note-choix">
        <legend>Votre note</legend>
        ${etoilesHTML}
      </fieldset>
      <div class="field">
        <label for="${id}-nom">Prénom affiché</label>
        <input type="text" id="${id}-nom" required maxlength="60" autocomplete="given-name" placeholder="Ex : Camille">
      </div>
      <div class="field">
        <label for="${id}-commentaire">Votre avis (facultatif)</label>
        <textarea id="${id}-commentaire" maxlength="1500" placeholder="Qu'avez-vous pensé de cette pièce ?"></textarea>
      </div>
      <button type="submit" class="btn btn-gold">Envoyer mon avis</button>
      <p class="form-note" role="alert" data-erreur style="display:none; color:var(--danger);"></p>
    </form>`;
}

function activerEtoiles(form) {
  const radios = form.querySelectorAll("input[type='radio']");
  const maj = () => {
    const note = Number(form.querySelector("input[type='radio']:checked")?.value || 0);
    form.querySelectorAll(".note-choix label").forEach((label, i) => label.classList.toggle("active", i < note));
  };
  radios.forEach((r) => r.addEventListener("change", maj));
  maj();
}

async function envoyerAvis(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const bouton = form.querySelector("button[type='submit']");
  const erreurEl = form.querySelector("[data-erreur]");
  const note = Number(form.querySelector("input[type='radio']:checked")?.value);
  const nom = form.querySelector("input[type='text']").value.trim();
  const commentaire = form.querySelector("textarea").value.trim();
  erreurEl.style.display = "none";

  if (!nom) {
    erreurEl.textContent = "Merci d'indiquer le prénom à afficher.";
    erreurEl.style.display = "block";
    return;
  }

  bouton.disabled = true;
  bouton.textContent = "Envoi...";
  const { error } = await supabaseClient.rpc("deposer_avis", {
    p_token: jeton,
    p_slug: form.dataset.slug,
    p_note: note,
    p_nom: nom,
    p_commentaire: commentaire,
  });
  if (error) {
    console.error("Avis non enregistré :", error);
    bouton.disabled = false;
    bouton.textContent = "Envoyer mon avis";
    erreurEl.textContent = error.code === "23505"
      ? "Vous avez déjà donné votre avis sur cette pièce."
      : "Votre avis n'a pas pu être enregistré, merci de réessayer.";
    erreurEl.style.display = "block";
    return;
  }
  form.innerHTML = `<p class="form-success" style="display:block;">Merci pour votre avis ! Il apparaîtra sur le site après relecture.</p>`;
}

async function initAvis() {
  if (!/^[a-f0-9]{64}$/.test(jeton)) {
    messageAvis("Ce lien d'avis n'est pas valide. Utilisez le lien reçu par e-mail avec votre commande.");
    return;
  }
  const { data, error } = await supabaseClient.rpc("avis_commande", { p_token: jeton });
  if (error) {
    console.error(error);
    messageAvis("Le service est momentanément indisponible, merci de réessayer plus tard.");
    return;
  }
  if (!data || data.length === 0) {
    messageAvis("Ce lien d'avis n'est pas valide ou la commande n'est pas encore confirmée.");
    return;
  }
  const aNoter = data.filter((p) => !p.deja_note);
  if (aNoter.length === 0) {
    messageAvis("Merci, vous avez déjà donné votre avis sur toutes les pièces de cette commande.");
    return;
  }
  zoneAvis.innerHTML = aNoter.map(formulaireAvis).join("");
  zoneAvis.querySelectorAll(".avis-form").forEach((form) => {
    activerEtoiles(form);
    form.addEventListener("submit", envoyerAvis);
  });
}

document.addEventListener("DOMContentLoaded", initAvis);
