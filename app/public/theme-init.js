// Aplica el tema guardado (claro | oscuro | auto) antes de que el navegador pinte la página.
// El motor completo (cambio en vivo, preferencia del sistema) está en src/lib/theme.ts.
(function () {
  try {
    var pref = localStorage.getItem('ainova_theme');
    var dark = pref === 'dark' || ((pref === 'auto' || !pref) && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
