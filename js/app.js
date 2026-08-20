(function(){
  "use strict";

  // ---------------- state ----------------
  let svgRoot = null;        // the live <svg> element being edited/rendered
  let svgDoc = null;         // parsed XML document (source of truth for export)
  let layerMeta = [];        // [{id, el, label, count, children:[{id, el, label, count}]}]
  let fileNameBase = "map";

  const NON_LAYER_IDS = new Set(["filters","deftemp","featurePaths","viewbox"]);
  // "viewbox" is the master group FMG wraps everything in — we look INSIDE it for real layers.

  const el = (sel, root=document) => root.querySelector(sel);

  const layerList = el("#layerList");
  const stage = el("#stage");
  const fileInput = el("#fileInput");
  const btnExport = el("#btnExport");
  const btnAll = el("#btnAll");
  const btnNone = el("#btnNone");
  const footerLayers = el("#footerLayers");
  const footerSize = el("#footerSize");
  const dropHint = el("#dropHint");
  const mainCanvas = el("#mainCanvas");
  const canvasToolbar = el("#canvasToolbar");
  const zoomReadout = el("#zoomReadout");
  const toast = el("#toast");

  function showToast(msg){
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(()=>toast.classList.remove("show"), 2600);
  }

  function humanBytes(n){
    if(n < 1024) return n + " B";
    if(n < 1024*1024) return (n/1024).toFixed(1) + " KB";
    return (n/1024/1024).toFixed(2) + " MB";
  }

  // human-friendly labels for known FMG layer ids
  const LABELS = {
    ocean:"Oceano", oceanLayers:"Oceano (gradiente)", oceanPattern:"Textura do oceano",
    landmass:"Massa terrestre", lakes:"Lagos", freshwater:"Água doce", rivers:"Rios",
    regions:"Regiões (cor)", statesBody:"Estados (cor)", provs:"Províncias",
    borders:"Fronteiras", stateBorders:"Fronteiras de estados", provinceBorders:"Fronteiras de províncias",
    routes:"Rotas", roads:"Estradas", trails:"Trilhas", searoutes:"Rotas marítimas",
    coastline:"Linha de costa", sea_island:"Ilhas", ice:"Gelo",
    terrain:"Relevo (ícones)", relief:"Relevo", icons:"Ícones de assentamentos",
    burgIcons:"Ícones de assentamentos", anchors:"Nomes de assentamentos",
    labels:"Rótulos de texto", burgLabels:"Nomes de cidades", states:"Nomes de estados",
    countries:"Nomes de estados", addedLabels:"Rótulos adicionais",
    emblems:"Brasões", markers:"Marcadores", zones:"Zonas", military:"Unidades militares",
    ruler:"Régua", scaleBar:"Escala", vignette:"Vinheta", compass:"Bússola",
    texture:"Textura do terreno", legend:"Legenda",
    village:"Vilas", town:"Cidades", city:"Cidades grandes", capital:"Capitais", fort:"Fortes"
  };

  function labelFor(id){
    if(LABELS[id]) return LABELS[id];
    const spaced = id.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]/g," ");
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  function guessColor(g){
    const fill = g.getAttribute("fill");
    if(fill && fill !== "none") return fill;
    const style = g.getAttribute("style") || "";
    const m = style.match(/(?:^|;)\s*fill:\s*(#[0-9a-fA-F]{3,6}|[a-z]+)/);
    if(m && m[1] !== "none") return m[1];
    const stroke = g.getAttribute("stroke");
    if(stroke && stroke !== "none") return stroke;
    return "#7c8aa0";
  }

  function countShapes(g){
    return g.querySelectorAll("path,circle,rect,polygon,polyline,line,use,text,image").length;
  }

  // ---------------- parsing ----------------
  function parseSVG(text){
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, "image/svg+xml");
    const errNode = doc.querySelector("parsererror");
    if(errNode) throw new Error("O arquivo não é um SVG válido.");
    const root = doc.documentElement;
    if(root.nodeName.toLowerCase() !== "svg") throw new Error("O arquivo não parece ser um SVG.");
    return doc;
  }

  function findLayerContainer(doc){
    // FMG wraps drawable layers inside <g id="viewbox">. Fall back to svg root children.
    return doc.getElementById("viewbox") || doc.documentElement;
  }

  function buildLayerMeta(doc){
    const container = findLayerContainer(doc);
    const meta = [];
    Array.from(container.children).forEach(g => {
      if(g.tagName.toLowerCase() !== "g") return;
      const id = g.getAttribute("id");
      if(!id || NON_LAYER_IDS.has(id)) return;

      const childGroups = Array.from(g.children).filter(c =>
        c.tagName.toLowerCase() === "g" && c.getAttribute("id")
      );

      // treat as "grouped" layer (with sub-layers) only if it has multiple named subgroups
      const hasNamedChildren = childGroups.length > 1;

      const entry = {
        id, el: g,
        label: labelFor(id),
        color: guessColor(g),
        count: countShapes(g),
        visible: true,
        open: false,
        children: []
      };

      if(hasNamedChildren){
        childGroups.forEach(cg => {
          const cid = cg.getAttribute("id");
          entry.children.push({
            id: cid, el: cg,
            label: labelFor(cid),
            color: guessColor(cg),
            count: countShapes(cg),
            visible: true
          });
        });
      }

      meta.push(entry);
    });
    return meta;
  }

  // ---------------- rendering the layer panel ----------------
  function renderPanel(){
    layerList.innerHTML = "";
    if(!layerMeta.length){
      layerList.innerHTML = '<div class="empty-state"><span class="glyph">✦</span><p>Nenhuma camada identificada neste arquivo.</p></div>';
      return;
    }
    layerMeta.forEach(layer => layerList.appendChild(renderRow(layer)));
    updateFooter();
  }

  function renderRow(layer, isChild=false){
    const row = document.createElement("div");
    row.className = "layer-row" + (layer.visible ? "" : " dimmed");
    row.dataset.id = layer.id;

    if(layer.children && layer.children.length){
      const caret = document.createElement("span");
      caret.className = "caret" + (layer.open ? " open" : "");
      caret.textContent = "▶";
      caret.onclick = (e) => { e.stopPropagation(); layer.open = !layer.open; renderPanel(); };
      row.appendChild(caret);
    } else if(!isChild){
      const spacer = document.createElement("span");
      spacer.className = "caret";
      row.appendChild(spacer);
    }

    const chk = document.createElement("span");
    chk.className = "chk" + (layer.visible ? " on" : "");
    row.appendChild(chk);

    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = layer.color;
    row.appendChild(sw);

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = layer.label;
    row.appendChild(name);

    const count = document.createElement("span");
    count.className = "count";
    count.textContent = layer.count;
    row.appendChild(count);

    row.onclick = () => toggleLayer(layer);

    const wrap = document.createElement("div");
    wrap.appendChild(row);

    if(layer.children && layer.children.length && layer.open){
      const sub = document.createElement("div");
      sub.className = "sub-list";
      layer.children.forEach(child => sub.appendChild(renderRow(child, true)));
      wrap.appendChild(sub);
    }
    return wrap;
  }

  function toggleLayer(layer){
    layer.visible = !layer.visible;
    layer.el.style.display = layer.visible ? "" : "none";
    if(layer.children){
      layer.children.forEach(c => {
        c.visible = layer.visible;
        c.el.style.display = layer.visible ? "" : "none";
      });
    }
    renderPanel();
  }

  function setAll(visible){
    layerMeta.forEach(layer => {
      layer.visible = visible;
      layer.el.style.display = visible ? "" : "none";
      if(layer.children) layer.children.forEach(c => {
        c.visible = visible;
        c.el.style.display = visible ? "" : "none";
      });
    });
    renderPanel();
  }

  function updateFooter(){
    let total = layerMeta.length;
    let visible = layerMeta.filter(l=>l.visible).length;
    footerLayers.textContent = `${visible}/${total} camadas visíveis`;
  }

  // ---------------- canvas / pan & zoom ----------------
  // rAF-throttled transform + pinch-zoom support (herdado do RPG Map Viewer)
  let originalWidth = null, originalHeight = null; // capturado ANTES de remover os atributos do SVG
  const panzoom = { x:0, y:0, scale:1 };
  let dragging = false, lastX=0, lastY=0;
  let raf = null;
  const pointers = new Map();   // touch pinch-zoom
  let pinchStartDist = 0, pinchStartScale = 1;

  function scheduleTransform(){
    if(raf) return;
    raf = requestAnimationFrame(() => {
      svgRoot.style.transformOrigin = "0 0";
      svgRoot.style.transform = `translate3d(${panzoom.x}px, ${panzoom.y}px, 0) scale(${panzoom.scale})`;
      zoomReadout.textContent = Math.round(panzoom.scale*100) + "%";
      raf = null;
    });
  }

  function mountStage(){
    stage.innerHTML = "";
    stage.appendChild(svgRoot);
    fitToScreen();
    canvasToolbar.style.display = "flex";
    zoomReadout.style.display = "block";
    dropHint.style.display = "none";
  }

  function fitToScreen(){
    const vb = svgRoot.getAttribute("viewBox");
    let w, h;
    if(vb){
      const parts = vb.split(/\s+/).map(Number);
      w = parts[2]; h = parts[3];
    } else {
      // o atributo width/height original já foi removido do elemento ao carregar
      // (para o CSS poder controlar o tamanho em tela), então usamos os valores
      // capturados no momento do upload em vez de reler do próprio elemento.
      w = originalWidth || parseFloat(svgRoot.getAttribute("width")) || 1000;
      h = originalHeight || parseFloat(svgRoot.getAttribute("height")) || 1000;
    }
    svgRoot.style.width = w + "px";
    svgRoot.style.height = h + "px";

    const cw = mainCanvas.clientWidth, ch = mainCanvas.clientHeight;
    const scale = Math.min(cw/w, ch/h) * 0.92;
    panzoom.scale = scale;
    panzoom.x = (cw - w*scale)/2;
    panzoom.y = (ch - h*scale)/2;
    scheduleTransform();
  }

  function zoomAt(clientX, clientY, factor){
    const rect = mainCanvas.getBoundingClientRect();
    const mx = clientX - rect.left, my = clientY - rect.top;
    const newScale = Math.min(20, Math.max(0.02, panzoom.scale * factor));
    panzoom.x = mx - (mx - panzoom.x) * (newScale/panzoom.scale);
    panzoom.y = my - (my - panzoom.y) * (newScale/panzoom.scale);
    panzoom.scale = newScale;
    scheduleTransform();
  }

  stage.addEventListener("mousedown", e => {
    if(!svgRoot) return;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    stage.classList.add("grabbing");
  });
  window.addEventListener("mousemove", e => {
    if(!dragging) return;
    panzoom.x += (e.clientX - lastX);
    panzoom.y += (e.clientY - lastY);
    lastX = e.clientX; lastY = e.clientY;
    scheduleTransform();
  });
  window.addEventListener("mouseup", () => { dragging = false; stage.classList.remove("grabbing"); });

  mainCanvas.addEventListener("wheel", e => {
    if(!svgRoot) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1/1.12;
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive:false });

  // touch: um dedo arrasta, dois dedos fazem pinch-zoom
  function touchDist(map){
    const pts = Array.from(map.values());
    return Math.hypot(pts[0].x-pts[1].x, pts[0].y-pts[1].y);
  }
  function touchMid(map){
    const pts = Array.from(map.values());
    return { x:(pts[0].x+pts[1].x)/2, y:(pts[0].y+pts[1].y)/2 };
  }

  stage.addEventListener("touchstart", e => {
    if(!svgRoot) return;
    Array.from(e.touches).forEach(t => pointers.set(t.identifier, {x:t.clientX, y:t.clientY}));
    if(pointers.size === 1){
      const [p] = pointers.values();
      dragging = true; lastX = p.x; lastY = p.y;
    } else if(pointers.size === 2){
      dragging = false;
      pinchStartDist = touchDist(pointers);
      pinchStartScale = panzoom.scale;
    }
  }, { passive:true });

  stage.addEventListener("touchmove", e => {
    if(!svgRoot) return;
    Array.from(e.touches).forEach(t => {
      if(pointers.has(t.identifier)) pointers.set(t.identifier, {x:t.clientX, y:t.clientY});
    });
    if(pointers.size === 1 && dragging){
      const [p] = pointers.values();
      panzoom.x += (p.x - lastX);
      panzoom.y += (p.y - lastY);
      lastX = p.x; lastY = p.y;
      scheduleTransform();
    } else if(pointers.size === 2){
      const dist = touchDist(pointers);
      const mid = touchMid(pointers);
      const factor = dist / (pinchStartDist || dist);
      const newScale = Math.min(20, Math.max(0.02, pinchStartScale * factor));
      const rect = mainCanvas.getBoundingClientRect();
      const mx = mid.x - rect.left, my = mid.y - rect.top;
      panzoom.x = mx - (mx - panzoom.x) * (newScale/panzoom.scale);
      panzoom.y = my - (my - panzoom.y) * (newScale/panzoom.scale);
      panzoom.scale = newScale;
      scheduleTransform();
    }
  }, { passive:true });

  function endTouch(e){
    Array.from(e.changedTouches).forEach(t => pointers.delete(t.identifier));
    if(pointers.size === 0) dragging = false;
    if(pointers.size < 2) pinchStartDist = 0;
  }
  stage.addEventListener("touchend", endTouch);
  stage.addEventListener("touchcancel", endTouch);

  el("#btnZoomIn").onclick = () => {
    const rect = mainCanvas.getBoundingClientRect();
    zoomAt(rect.left + rect.width/2, rect.top + rect.height/2, 1.25);
  };
  el("#btnZoomOut").onclick = () => {
    const rect = mainCanvas.getBoundingClientRect();
    zoomAt(rect.left + rect.width/2, rect.top + rect.height/2, 1/1.25);
  };
  el("#btnZoomReset").onclick = fitToScreen;
  window.addEventListener("resize", () => { if(svgRoot) fitToScreen(); });

  // ---------------- load flow ----------------
  function loadFile(file){
    if(!file) return;
    if(!/\.svg$/i.test(file.name) && file.type !== "image/svg+xml"){
      showToast("Envie um arquivo .svg");
      return;
    }
    fileNameBase = file.name.replace(/\.svg$/i, "");
    const reader = new FileReader();
    reader.onload = () => {
      try{
        svgDoc = parseSVG(reader.result);
        svgRoot = svgDoc.documentElement;
        // captura as dimensões originais ANTES de remover os atributos,
        // para servirem de fallback confiável quando o arquivo não tem viewBox
        originalWidth = parseFloat(svgRoot.getAttribute("width")) || null;
        originalHeight = parseFloat(svgRoot.getAttribute("height")) || null;
        svgRoot.removeAttribute("width");
        svgRoot.removeAttribute("height");
        svgRoot.style.maxWidth = "none";
        svgRoot.style.maxHeight = "none";
        layerMeta = buildLayerMeta(svgDoc);
        mountStage();
        renderPanel();
        btnExport.disabled = false;
        btnAll.disabled = false;
        btnNone.disabled = false;
        footerSize.textContent = humanBytes(file.size);
        showToast(`Mapa carregado — ${layerMeta.length} camadas encontradas`);
      }catch(err){
        showToast(err.message || "Falha ao ler o SVG.");
        console.error(err);
      }
    };
    reader.onerror = () => showToast("Não foi possível ler o arquivo.");
    reader.readAsText(file);
  }

  fileInput.addEventListener("change", e => loadFile(e.target.files[0]));

  ["dragenter","dragover"].forEach(evt =>
    mainCanvas.addEventListener(evt, e => { e.preventDefault(); mainCanvas.classList.add("drag-over"); })
  );
  ["dragleave","drop"].forEach(evt =>
    mainCanvas.addEventListener(evt, e => { e.preventDefault(); mainCanvas.classList.remove("drag-over"); })
  );
  mainCanvas.addEventListener("drop", e => {
    const file = e.dataTransfer.files[0];
    loadFile(file);
  });

  btnAll.onclick = () => setAll(true);
  btnNone.onclick = () => setAll(false);

  // ---------------- export ----------------
  btnExport.onclick = () => {
    if(!svgDoc) return;
    // clone the whole source doc so we don't touch the live preview / its inline transform styles
    const clone = svgDoc.documentElement.cloneNode(true);

    if(!clone.getAttribute("viewBox") && svgRoot.getAttribute("viewBox")){
      clone.setAttribute("viewBox", svgRoot.getAttribute("viewBox"));
    }
    clone.style.transform = "";
    clone.style.width = "";
    clone.style.height = "";
    clone.style.maxWidth = "";
    clone.style.maxHeight = "";

    function pruneHidden(sourceMeta, cloneContainer){
      Array.from(cloneContainer.children).forEach(node => {
        if(node.tagName && node.tagName.toLowerCase() === "g"){
          const id = node.getAttribute("id");
          const match = sourceMeta.find(l => l.id === id);
          if(match && !match.visible){
            node.remove();
          } else if(match && match.children && match.children.length){
            Array.from(node.children).forEach(sub => {
              const subId = sub.getAttribute && sub.getAttribute("id");
              const subMatch = match.children.find(c => c.id === subId);
              if(subMatch && !subMatch.visible) sub.remove();
            });
          }
        }
      });
    }
    const cloneViewbox = Array.from(clone.querySelectorAll("g")).find(g => g.getAttribute("id") === "viewbox") || clone;
    pruneHidden(layerMeta, cloneViewbox);

    const serializer = new XMLSerializer();
    let out = serializer.serializeToString(clone);
    if(!out.startsWith("<?xml")){
      out = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>' + out;
    }
    const blob = new Blob([out], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileNameBase + "-editado.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("SVG exportado.");
  };

})();
