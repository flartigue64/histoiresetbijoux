/**
 * paiement-test.js
 * PAIEMENT SIMULÉ avec vérification bancaire 3D Secure — pour les tests uniquement.
 * Aucun vrai argent, aucune vraie banque.
 *
 * Étapes du paiement :
 *   1. Contrôle de la carte (numéro, date, cryptogramme) et du solde
 *   2. Vérification 3D Secure : la "banque" envoie un code à 6 chiffres, à saisir
 *      (valable 3 minutes, 3 essais maximum, usage unique)
 *   3. Seulement si le code est bon : débit de l'acheteur, crédit du vendeur
 *
 * Deux faux comptes : l'acheteur (cliente) et le vendeur (l'atelier).
 * Les soldes et l'historique sont conservés dans localStorage.
 *
 * À charger dans panier.html AVANT panier.js :
 *   <script src="assets/js/paiement-test.js"></script>
 *
 * IMPORTANT : une vraie sécurité de paiement se fait côté serveur (Stripe, etc.).
 * Ce fichier sert uniquement à valider le parcours de commande.
 */

const COMPTES_TEST_INITIAUX = {
  acheteur: {
    titulaire: "Client Test",
    iban: "FR76 3000 6000 0112 3456 7890 189",
    carte: "4242 4242 4242 4242", // numéro de test
    expiration: "12/30",
    cvc: "123",
    solde: 500.0,
  },
  vendeur: {
    titulaire: "Judit création",
    iban: "FR76 1234 5678 9012 3456 7890 123",
    solde: 0.0,
  },
  historique: [],
};

const CLE_COMPTES_TEST = "comptes_test_paiement";
const DUREE_CODE_3DS_SECONDES = 180;
const ESSAIS_MAX_3DS = 3;

function lireComptesTest() {
  try {
    const brut = localStorage.getItem(CLE_COMPTES_TEST);
    if (brut) {
      const comptes = JSON.parse(brut);
      comptes.historique = comptes.historique || [];
      return comptes;
    }
  } catch (e) {}
  return structuredClone(COMPTES_TEST_INITIAUX);
}

function ecrireComptesTest(comptes) {
  localStorage.setItem(CLE_COMPTES_TEST, JSON.stringify(comptes));
}

/** Remet les soldes et l'historique à zéro (console : reinitialiserComptesTest()) */
function reinitialiserComptesTest() {
  ecrireComptesTest(structuredClone(COMPTES_TEST_INITIAUX));
}

function formaterEuroTest(n) {
  return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

function genererCode6Chiffres() {
  const t = new Uint32Array(1);
  crypto.getRandomValues(t);
  return String(t[0] % 1000000).padStart(6, "0");
}

/**
 * Fenêtre de vérification bancaire (3D Secure simulé).
 * Le "SMS" de la banque est affiché dans la fenêtre : en vrai, il arriverait
 * sur le téléphone de la cliente.
 * Retourne { ok: true } ou { ok: false, message }.
 */
function demanderCode3DS({ montant, derniers4 }) {
  return new Promise((resolve) => {
    const code = genererCode6Chiffres();
    let essais = 0;
    let secondesRestantes = DUREE_CODE_3DS_SECONDES;

    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:99999;padding:16px;font-family:system-ui,sans-serif;";
    overlay.innerHTML = `
      <div style="background:#fff;color:#222;border-radius:12px;max-width:380px;width:100%;padding:24px;box-shadow:0 10px 40px rgba(0,0,0,.3);">
        <div style="font-weight:600;font-size:18px;margin-bottom:4px;">Banque Test — Vérification 3D Secure</div>
        <div data-info style="font-size:14px;color:#555;margin-bottom:16px;"></div>
        <div style="background:#f3f6fb;border:1px dashed #9db4d8;border-radius:8px;padding:10px 12px;font-size:13px;margin-bottom:16px;">
          <div style="color:#667;margin-bottom:4px;">SMS simulé de Banque Test :</div>
          <div data-sms style="font-weight:600;"></div>
        </div>
        <label style="font-size:14px;display:block;margin-bottom:6px;">Code reçu par SMS (6 chiffres)</label>
        <input data-code type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
          style="width:100%;box-sizing:border-box;font-size:22px;letter-spacing:6px;text-align:center;padding:10px;border:1px solid #bbb;border-radius:8px;">
        <div data-erreur style="color:#b3261e;font-size:13px;min-height:18px;margin-top:8px;"></div>
        <div data-timer style="font-size:12px;color:#667;margin-bottom:12px;"></div>
        <div style="display:flex;gap:8px;">
          <button data-annuler type="button" style="flex:1;padding:10px;border:1px solid #bbb;background:#fff;border-radius:8px;cursor:pointer;">Annuler</button>
          <button data-valider type="button" style="flex:1;padding:10px;border:0;background:#1f6feb;color:#fff;border-radius:8px;cursor:pointer;font-weight:600;">Valider</button>
        </div>
      </div>`;

    const q = (s) => overlay.querySelector(s);
    q("[data-info]").textContent =
      `Paiement de ${formaterEuroTest(montant)} à Judit création avec la carte •••• ${derniers4}.`;
    q("[data-sms]").textContent =
      `Votre code de validation est ${code}. Ne le communiquez à personne.`;

    const afficherTimer = () => {
      const m = Math.floor(secondesRestantes / 60);
      const s = String(secondesRestantes % 60).padStart(2, "0");
      q("[data-timer]").textContent = `Code valable encore ${m}:${s}`;
    };
    afficherTimer();

    const minuteur = setInterval(() => {
      secondesRestantes--;
      if (secondesRestantes <= 0) {
        fermer({ ok: false, message: "Code expiré : le paiement a été annulé." });
      } else {
        afficherTimer();
      }
    }, 1000);

    function surTouche(e) {
      if (e.key === "Escape") fermer({ ok: false, message: "Paiement annulé." });
      if (e.key === "Enter") valider();
    }

    function fermer(resultat) {
      clearInterval(minuteur);
      document.removeEventListener("keydown", surTouche);
      overlay.remove();
      resolve(resultat);
    }

    function valider() {
      const saisi = q("[data-code]").value.trim();
      const erreur = q("[data-erreur]");
      if (!/^\d{6}$/.test(saisi)) {
        erreur.textContent = "Le code comporte exactement 6 chiffres.";
        return;
      }
      if (saisi === code) {
        fermer({ ok: true });
        return;
      }
      essais++;
      if (essais >= ESSAIS_MAX_3DS) {
        fermer({ ok: false, message: "Trop de tentatives : paiement bloqué par la banque." });
        return;
      }
      const reste = ESSAIS_MAX_3DS - essais;
      erreur.textContent = `Code incorrect. ${reste} essai${reste > 1 ? "s" : ""} restant${reste > 1 ? "s" : ""}.`;
      q("[data-code]").value = "";
      q("[data-code]").focus();
    }

    q("[data-valider]").addEventListener("click", valider);
    q("[data-annuler]").addEventListener("click", () =>
      fermer({ ok: false, message: "Paiement annulé." })
    );
    document.addEventListener("keydown", surTouche);

    document.body.appendChild(overlay);
    q("[data-code]").focus();
  });
}

/**
 * Simule un paiement par carte avec vérification 3D Secure.
 * Retourne { ok: true, reference } ou { ok: false, message }.
 * Rien n'est débité tant que le code 3D Secure n'est pas validé.
 */
async function payerEnModeTest({ numeroCarte, expiration, cvc, montant }) {
  await new Promise((r) => setTimeout(r, 600)); // latence simulée

  if (!(montant > 0)) {
    return { ok: false, message: "Montant invalide." };
  }

  const propre = (s) => String(s || "").replace(/\s/g, "");
  let comptes = lireComptesTest();
  const a = comptes.acheteur;

  // Étape 1 : contrôle de la carte et du solde (aucun débit à ce stade)
  if (propre(numeroCarte) !== propre(a.carte)) {
    return { ok: false, message: "Carte refusée (numéro inconnu)." };
  }
  if (String(expiration || "").trim() !== a.expiration || String(cvc || "").trim() !== a.cvc) {
    return { ok: false, message: "Carte refusée (date ou cryptogramme invalide)." };
  }
  if (a.solde < montant) {
    return { ok: false, message: "Paiement refusé : solde insuffisant." };
  }

  // Étape 2 : vérification bancaire 3D Secure
  const verif = await demanderCode3DS({ montant, derniers4: propre(a.carte).slice(-4) });
  if (!verif.ok) return verif;

  // Étape 3 : débit / crédit (on relit les comptes au cas où ils auraient changé)
  comptes = lireComptesTest();
  if (comptes.acheteur.solde < montant) {
    return { ok: false, message: "Paiement refusé : solde insuffisant." };
  }
  comptes.acheteur.solde = Math.round((comptes.acheteur.solde - montant) * 100) / 100;
  comptes.vendeur.solde = Math.round((comptes.vendeur.solde + montant) * 100) / 100;

  const reference = "TEST-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  comptes.historique.push({
    reference,
    montant,
    date: new Date().toISOString(),
    statut: "payé",
  });
  comptes.historique = comptes.historique.slice(-50);
  ecrireComptesTest(comptes);

  return { ok: true, reference };
}

/**
 * Annule un paiement déjà débité (utilisé si l'enregistrement de la commande échoue).
 */
async function rembourserEnModeTest(reference) {
  const comptes = lireComptesTest();
  const op = comptes.historique.find((h) => h.reference === reference);
  if (!op || op.statut === "remboursé") return false;

  comptes.acheteur.solde = Math.round((comptes.acheteur.solde + op.montant) * 100) / 100;
  comptes.vendeur.solde = Math.round((comptes.vendeur.solde - op.montant) * 100) / 100;
  op.statut = "remboursé";
  ecrireComptesTest(comptes);
  return true;
}
