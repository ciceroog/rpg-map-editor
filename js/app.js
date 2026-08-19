// ---------------------------------------------------------------
// Configuração das camadas
// Cada entrada corresponde a um id de <g> dentro do SVG.
// "children" são sub-grupos que podem ser ligados/desligados
// independentemente do pai.
// ---------------------------------------------------------------
const LAYER_CONFIG = [
  { id: "ocean",     label: "Oceano" },
  { id: "landmass",  label: "Terra" },
  { id: "coastline", label: "Litoral" },
  { id: "lakes",     label: "Lagos / Água doce" },
  { id: "rivers",    label: "Rios" },
  { id: "ice",       label: "Gelo" },
  {
    id: "regions",
    label: "Territórios",
    children: [
      { id: "statesBody", label: "Reinos / Estados" }
    ]
  },
  {
    id: "routes",
    label: "Rotas",
    children: [
      { id: "roads",     label: "Estradas" },
      { id: "trails",    label: "Trilhas" },
      { id: "searoutes", label: "Rotas marítimas" }
    ]
  },
  {
    id: "icons",
    label: "Ícones",
    children: [
      { id: "burgIcons", label: "Cidades" },
      { id: "anchors",   label: "Portos / Âncoras" }
    ]
  },
  { id: "scaleBar", label: "Escala" },
  { id: "vignette", label: "Vinheta" }
];

const SVG_PATH = "assets/map.svg";

const state = {
  scale: 1,
  x: 0,
  y: 0,
  dragging: false,
  lastX: 0,
  lastY: 0
};

const canvas = document.getElementById("canvas");
const viewport = document.getElementById("viewport");
const svgContainer = document.getElementById("svg-container");
const layerList = document.getElementById("layer-list");

function applyTransform() {
  canvas.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
}

function centerAndFit(svgEl) {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  const bbox = { w: parseFloat(svgEl.getAttribute("width")) || 1920, h: parseFloat(svgEl.getAttribute("height")) || 945 };
  const scale = Math.min(vw / bbox.w, vh / bbox.h) * 0.92;
  state.scale = scale;
  state.x = (vw - bbox.w * scale) / 2;
  state.y = (vh - bbox.h * scale) / 2;
  applyTransform();
}

function buildLayerUI(svgRoot) {
  layerList.innerHTML = "";

  LAYER_CONFIG.forEach(layer => {
    const groupEl = svgRoot.querySelector(`#${CSS.escape(layer.id)}`);
    if (!groupEl) return; // camada não existe neste mapa

    const wrapper = document.createElement("div");
    wrapper.className = "layer-group";

    wrapper.appendChild(makeToggleRow(layer.id, layer.label, groupEl, "parent"));

    if (layer.children) {
      layer.children.forEach(child => {
        const childEl = svgRoot.querySelector(`#${CSS.escape(child.id)}`);
        if (!childEl) return;
        wrapper.appendChild(makeToggleRow(child.id, child.label, childEl, "child"));
      });
    }

    layerList.appendChild(wrapper);
  });
}

function makeToggleRow(id, label, targetEl, kind) {
  const row = document.createElement("label");
  row.className = `layer-item ${kind}`;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;
  checkbox.addEventListener("change", () => {
    targetEl.style.display = checkbox.checked ? "" : "none";
  });

  const span = document.createElement("span");
  span.textContent = label;

  row.appendChild(checkbox);
  row.appendChild(span);
  row.dataset.targetId = id;
  return row;
}

function setAllLayers(visible) {
  layerList.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.checked = visible;
    cb.dispatchEvent(new Event("change"));
  });
}

// ---------------------------------------------------------------
// Carregamento do SVG
// ---------------------------------------------------------------
async function loadMap() {
  const res = await fetch(SVG_PATH);
  const svgText = await res.text();
  svgContainer.innerHTML = svgText;

  const svgEl = svgContainer.querySelector("svg");
  if (!svgEl) {
    svgContainer.textContent = "Não foi possível carregar o mapa.";
    return;
  }

  buildLayerUI(svgEl);
  centerAndFit(svgEl);
}

// ---------------------------------------------------------------
// Pan (arrastar) e Zoom (scroll)
// ---------------------------------------------------------------
viewport.addEventListener("mousedown", e => {
  state.dragging = true;
  state.lastX = e.clientX;
  state.lastY = e.clientY;
  viewport.classList.add("dragging");
});

window.addEventListener("mousemove", e => {
  if (!state.dragging) return;
  const dx = e.clientX - state.lastX;
  const dy = e.clientY - state.lastY;
  state.lastX = e.clientX;
  state.lastY = e.clientY;
  state.x += dx;
  state.y += dy;
  applyTransform();
});

window.addEventListener("mouseup", () => {
  state.dragging = false;
  viewport.classList.remove("dragging");
});

viewport.addEventListener("wheel", e => {
  e.preventDefault();
  const zoomIntensity = 0.0015;
  const delta = -e.deltaY * zoomIntensity;
  const newScale = Math.min(Math.max(state.scale * (1 + delta), 0.05), 20);

  // zoom em direção ao cursor
  const rect = viewport.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;

  const ratio = newScale / state.scale;
  state.x = mouseX - (mouseX - state.x) * ratio;
  state.y = mouseY - (mouseY - state.y) * ratio;
  state.scale = newScale;

  applyTransform();
}, { passive: false });

// Touch support (básico, um dedo = pan)
let touchStart = null;
viewport.addEventListener("touchstart", e => {
  if (e.touches.length === 1) {
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }
});
viewport.addEventListener("touchmove", e => {
  if (e.touches.length === 1 && touchStart) {
    const dx = e.touches[0].clientX - touchStart.x;
    const dy = e.touches[0].clientY - touchStart.y;
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    state.x += dx;
    state.y += dy;
    applyTransform();
  }
}, { passive: true });

document.getElementById("show-all").addEventListener("click", () => setAllLayers(true));
document.getElementById("hide-all").addEventListener("click", () => setAllLayers(false));
document.getElementById("reset-view").addEventListener("click", () => {
  const svgEl = svgContainer.querySelector("svg");
  if (svgEl) centerAndFit(svgEl);
});

loadMap();
