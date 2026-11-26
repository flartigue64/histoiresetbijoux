/**
 * Page de désinscription de la newsletter : le lien de chaque lettre contient un jeton
 * personnel (?t=...). Un clic sur le bouton retire l'adresse de la liste.
 */
document.addEventListener("DOMContentLoaded", () => {
  const message = document.getElementById("desinscription-message");
  const bouton = document.getElementById("btn-desinscrire");
  const jeton = new URLSearchParams(location.search).get("t") || "";

  if (!/^[0-9a-f]{48}$/.test(jeton)) {
    message.textContent = "Ce lien de désinscription n'est pas complet. Écrivez-moi depuis la page Contact et je vous retirerai de la liste.";
    return;
  }
  bouton.hidden = false;
  bouton.addEventListener("click", async () => {
    bouton.disabled = true;
    message.textContent = "Un instant...";
    const { data, error } = await supabaseClient.rpc("desinscrire_newsletter", { p_token: jeton });
    if (error) {
      bouton.disabled = false;
      message.textContent = "La désinscription n'a pas fonctionné, merci de réessayer dans quelques instants.";
      return;
    }
    bouton.hidden = true;
    message.textContent = data
      ? "C'est fait : vous ne recevrez plus la newsletter. Merci de l'avoir suivie !"
      : "Cette adresse n'est plus inscrite : vous ne recevrez plus la newsletter.";
  });
});
