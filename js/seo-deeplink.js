(function () {
  var params = new URLSearchParams(window.location.search);
  if (params.get("module") !== "electro" || params.get("formula") !== "ohm") return;

  function openOhmCalculator() {
    if (typeof selectModule !== "function" || typeof setFormula !== "function") return;
    if (!window.FORMS || !window.FORMS.electro || !window.FORMS.electro.ohm) return;
    selectModule("electro");
    setFormula("electro", "ohm");
  }

  document.addEventListener("DOMContentLoaded", openOhmCalculator, { once: true });
})();
