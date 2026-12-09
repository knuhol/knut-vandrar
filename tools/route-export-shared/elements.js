export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "className" || name === "textContent" || name === "checked" || name === "value") node[name] = value;
    else if (name === "ref") value(node);
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (value !== false && value !== undefined) node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

function icon(name) {
  return element("img", { className: "control-icon", alt: "", "aria-hidden": "true", src: new URL(`icons/${name}.svg`, import.meta.url).href });
}

export function button(text, onclick, { primary = false, disabled = false, iconName } = {}) {
  return element("button", { type: "button", className: primary ? "primary" : "", onclick, disabled },
    iconName ? icon(iconName) : null, text);
}

export function labeled(label, input) {
  return element("label", { className: "field" }, label, input);
}

export function select(options, value, onchange) {
  const node = element("select", { onchange }, ...options.map(([key, text]) => element("option", { value: key }, text)));
  node.value = value;
  return node;
}

export function feedback(text, tone = "info") {
  return element("p", { className: "notice " + tone, role: tone === "error" ? "alert" : "status" },
    icon(tone === "success" ? "circle-check" : "alert-circle"), text);
}

export function row(label, value) {
  return element("div", { className: "pair" }, element("dt", {}, label), element("dd", {}, value));
}


export function metricCards(totals, digits = 2, elevationDigits = 2) {
  const cards = Object.entries(totals).map(([key, { value, missing, unreadable, failed, approximate, basis }]) => {
    const label = key[0].toUpperCase() + key.slice(1);
    const display = value === null ? "Unavailable"
      : key === "distance" ? `${(value / 1000).toFixed(digits)} km` : `${value.toFixed(elevationDigits)} m`;
    const details = [
      missing && `${missing} unreported`, unreadable && `${unreadable} unreadable`,
      failed && `${failed} couldn’t load`, approximate && !basis && `${approximate} rounded`,
    ].filter(Boolean);
    return { label, display, details, basis };
  });
  const coverage = cards.filter(({ details }) => details.length)
    .map(({ label, details }) => `${label} · ${details.join(", ")}`);
  return element("div", { className: "stack" },
    element("dl", { className: "metric-grid" }, ...cards.map(({ label, display, basis }) =>
      element("div", {}, element("dt", { className: "secondary" }, label),
        element("dd", {}, element("strong", {}, display), basis ? element("small", { className: "basis" }, basis) : null)))),
    coverage.length ? element("small", {}, coverage.join(" · ")) : null);
}
