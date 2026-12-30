(function () {
  var params = new URLSearchParams(window.location.search);
  var targets = {
    "electro:ohm": { module: "electro", formula: "ohm" },
    "med:imc": { module: "med", formula: "imc" },
    "unit:longitud": { module: "unit", formula: "longitud" }
  };
  var target = targets[params.get("module") + ":" + params.get("formula")];
  if (!target) return;

  function openDeepLinkedCalculator() {
    if (typeof selectModule !== "function" || typeof setFormula !== "function") return;
    if (!window.FORMS || !window.FORMS[target.module] || !window.FORMS[target.module][target.formula]) return;
    selectModule(target.module);
    setFormula(target.module, target.formula);
  }

  document.addEventListener("DOMContentLoaded", openDeepLinkedCalculator, { once: true });
})();
