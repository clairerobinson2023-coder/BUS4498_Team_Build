(() => {
  const storageKey = "tripsync-efficiency-report";
  const form = document.querySelector("#efficiency-form");
  const result = document.querySelector("#efficiency-result");
  const reset = document.querySelector("#efficiency-reset");
  if (!form || !result) return;

  const fields = ["beforeSeconds", "beforeCalls", "beforeCost", "afterSeconds", "afterCalls", "afterCost", "testCase"];
  const read = () => Object.fromEntries(fields.map((name) => [name, form.elements[name].value]));
  const write = (data) => fields.forEach((name) => { if (data?.[name] !== undefined) form.elements[name].value = data[name]; });
  const number = (name) => Number(form.elements[name].value);
  const percent = (before, after) => before > 0 ? `${Math.max(0, ((before - after) / before) * 100).toFixed(1)}%` : "not available";

  function render() {
    const beforeSeconds = number("beforeSeconds");
    const afterSeconds = number("afterSeconds");
    const beforeCalls = number("beforeCalls");
    const afterCalls = number("afterCalls");
    const beforeCost = number("beforeCost");
    const afterCost = number("afterCost");
    const hasTimes = Number.isFinite(beforeSeconds) && Number.isFinite(afterSeconds) && beforeSeconds > 0 && afterSeconds >= 0;
    const hasCalls = Number.isFinite(beforeCalls) && Number.isFinite(afterCalls) && beforeCalls > 0 && afterCalls >= 0;
    const hasCosts = form.elements.beforeCost.value !== "" && form.elements.afterCost.value !== "" && Number.isFinite(beforeCost) && Number.isFinite(afterCost) && beforeCost > 0 && afterCost >= 0;
    while (result.firstChild) result.removeChild(result.firstChild);
    if (!hasTimes && !hasCalls && !hasCosts) {
      result.append(Object.assign(document.createElement("strong"), { textContent: "Enter measurements to calculate the change." }), Object.assign(document.createElement("span"), { textContent: "Results stay in this browser and are not sent to TripSync." }));
      return;
    }
    const title = document.createElement("strong"); title.textContent = "Measured change"; result.append(title);
    const list = document.createElement("div"); list.className = "efficiency-result-grid";
    const add = (label, value) => { const item = document.createElement("div"); item.innerHTML = `<span>${label}</span><strong>${value}</strong>`; list.append(item); };
    if (hasTimes) add("Time saved", `${Math.max(0, beforeSeconds - afterSeconds).toFixed(1)} seconds · ${percent(beforeSeconds, afterSeconds)} faster`);
    if (hasCalls) add("Provider calls avoided", `${Math.max(0, beforeCalls - afterCalls)} · ${percent(beforeCalls, afterCalls)} fewer`);
    if (hasCosts) add("Estimated cost saved", `$${Math.max(0, beforeCost - afterCost).toFixed(2)} · ${percent(beforeCost, afterCost)} lower`);
    result.append(list);
    const note = document.createElement("span"); note.textContent = form.elements.testCase.value ? `Test case: ${form.elements.testCase.value}` : "Add the exact test case used before presenting this evidence."; result.append(note);
  }

  const saved = JSON.parse(window.localStorage.getItem(storageKey) || "null");
  if (saved) { write(saved); render(); }
  form.addEventListener("input", render);
  form.addEventListener("submit", (event) => { event.preventDefault(); window.localStorage.setItem(storageKey, JSON.stringify(read())); render(); });
  reset?.addEventListener("click", () => { window.localStorage.removeItem(storageKey); form.reset(); render(); });
})();
