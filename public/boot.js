// Shown while the program itself downloads, and when it cannot (kept outside the bundle on purpose).
(function () {
  var root = document.getElementById('root');
  function failed(e) {
    if (!e.target || e.target.tagName !== 'SCRIPT') return;
    root.innerHTML = '<div class="boot"><b>Chargement interrompu</b><p>Le jeu n’a pas pu être téléchargé en entier. Vérifiez votre connexion.</p><button type="button">Réessayer</button></div>';
    root.querySelector('button').addEventListener('click', function () { location.reload(); });
  }
  window.addEventListener('error', failed, true);
})();
