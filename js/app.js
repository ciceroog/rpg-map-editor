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
  const textList = el("#textList");
  const stage = el("#stage");
  const fileInput = el("#fileInput");
  const btnExport = el("#btnExport");
  const btnAll = el("#btnAll");
  const btnNone = el("#btnNone");
  const footerStatus = el("#footerStatus");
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
  // Dicionário completo, baseado no registro oficial de camadas do Azgaar FMG
  // (src/components/layers.ts) — cobre todos os 38 grupos que o app pode gerar.
  // Chave = id real do grupo SVG (que às vezes difere do "id" conceitual da
  // camada no registro, ex: heightmap→terrs, relief→terrain, states→regions).
  const LABELS = {
    // oceano
    ocean:"Oceano", oceanLayers:"Oceano (gradiente)", oceanPattern:"Textura do oceano",
    // terra / relevo
    landmass:"Massa terrestre", texture:"Textura do terreno",
    terrs:"Mapa de alturas (relevo colorido)", oceanHeights:"Alturas do oceano", landHeights:"Alturas da terra",
    terrain:"Relevo (ícones)",
    // água
    lakes:"Lagos", freshwater:"Água doce", salt:"Lagos salgados", sinkhole:"Dolinas",
    frozen:"Lagos congelados", lava:"Lagos de lava", dry:"Lagos secos", rivers:"Rios",
    // grade / depuração
    biomes:"Biomas", cells:"Células (grade)", gridOverlay:"Grade (overlay)", coordinates:"Coordenadas",
    debug:"Elementos de depuração",
    // bússola
    compass:"Bússola", compassRose:"Rosa dos ventos",
    // religiões / culturas
    relig:"Religiões", cults:"Culturas",
    // território político
    regions:"Territórios / Estados", statesBody:"Estados (preenchimento)", statesHalo:"Estados (contorno)",
    provs:"Províncias", zones:"Zonas",
    borders:"Fronteiras", stateBorders:"Fronteiras de estados", provinceBorders:"Fronteiras de províncias",
    // rotas
    routes:"Rotas", roads:"Estradas", trails:"Trilhas", searoutes:"Rotas marítimas",
    // clima
    temperature:"Temperatura", precipitation:"Precipitação", prec:"Precipitação",
    // costa / gelo
    coastline:"Linha de costa", sea_island:"Ilhas (mar)", lake_island:"Ilhas (lago)", ice:"Gelo",
    // economia
    goods:"Mercadorias / Recursos", goodsCells:"Mercadorias (células)", goodsIcons:"Mercadorias (ícones)",
    goodsBurgs:"Mercadorias (cidades)", markets:"Mercados", tradeAnimation:"Animação de comércio",
    // população
    population:"População", rural:"População rural", urban:"População urbana",
    // brasões
    emblems:"Brasões", burgEmblems:"Brasões de cidades", provinceEmblems:"Brasões de províncias",
    stateEmblems:"Brasões de estados",
    // assentamentos
    icons:"Ícones de assentamentos", burgIcons:"Ícones de cidades", anchors:"Marcadores de ancoragem",
    // texto
    labels:"Rótulos de texto",
    "labels-capital":"Rótulos de capitais", "labels-state":"Rótulos de estados",
    "labels-city":"Rótulos de cidades", "labels-town":"Rótulos de vilarejos",
    "labels-lake":"Rótulos de lagos", "labels-island":"Rótulos de ilhas",
    "labels-addedLabels":"Rótulos adicionais",
    // militar / marcadores / medição
    armies:"Unidades militares", military:"Unidades militares", markers:"Marcadores",
    ruler:"Réguas de medição", fogging:"Névoa (fog of war)",
    // fora da área pannable (viewbox) — normalmente não aparecem no editor, mas documentados
    scaleBar:"Escala", vignette:"Vinheta", legend:"Legenda",
    // subtipos de ícones de assentamento, usados às vezes como ids de subgrupo
    village:"Vilas", town:"Cidades", city:"Cidades grandes", capital:"Capitais", fort:"Fortes"
  };

  function labelFor(id){
    if(LABELS[id]) return LABELS[id];
    if(id.startsWith("labels-")){
      const rest = id.slice(7).replace(/([a-z])([A-Z])/g,"$1 $2");
      return "Rótulos de " + (rest.charAt(0).toLowerCase() + rest.slice(1));
    }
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
    if(activeTab === "texts"){
      const total = textMeta.length;
      const visible = textMeta.filter(t=>t.visible).length;
      footerStatus.textContent = `${visible}/${total} textos visíveis`;
    } else {
      const total = layerMeta.length;
      const visible = layerMeta.filter(l=>l.visible).length;
      footerStatus.textContent = `${visible}/${total} camadas visíveis`;
    }
  }

  // ---------------- tabs ----------------
  let activeTab = "layers";
  const tabBtnLayers = el("#tabBtnLayers");
  const tabBtnTexts = el("#tabBtnTexts");
  const panelLayers = el("#panelLayers");
  const panelTexts = el("#panelTexts");
  const btnAddLabel = el("#btnAddLabel");

  function setTab(tab){
    activeTab = tab;
    tabBtnLayers.classList.toggle("active", tab === "layers");
    tabBtnTexts.classList.toggle("active", tab === "texts");
    panelLayers.hidden = tab !== "layers";
    panelTexts.hidden = tab !== "texts";
    updateFooter();
  }
  tabBtnLayers.onclick = () => setTab("layers");
  tabBtnTexts.onclick = () => setTab("texts");

  // ---------------- text / label editor ----------------
  // Só considera <text> dentro do grupo "viewbox" (o conteúdo real do mapa),
  // o que já exclui automaticamente textos de UI fixa como a escala.
  let textMeta = [];      // [{uid, el, lines:[tspanOrTextEl,...], contextLabel, visible}]
  let selectedTextUid = null;
  let textUidCounter = 0;
  let selectionLayer = null; // <g> dentro do svgRoot usado para desenhar o destaque de seleção

  function nearestContextLabel(textEl){
    let node = textEl.parentElement;
    while(node && node !== svgRoot){
      const id = node.getAttribute && node.getAttribute("id");
      if(id && id !== "viewbox") return labelFor(id);
      node = node.parentElement;
    }
    return "Rótulo";
  }

  function buildTextMeta(){
    textMeta = [];
    if(!svgRoot) return;
    const container = findLayerContainer(svgDoc);
    const texts = Array.from(container.querySelectorAll("text"));
    texts.forEach(t => {
      const tspans = Array.from(t.querySelectorAll("tspan"));
      const lines = tspans.length ? tspans : [t];
      textMeta.push({
        uid: "t" + (textUidCounter++),
        el: t,
        lines,
        contextLabel: nearestContextLabel(t),
        visible: t.style.display !== "none"
      });
    });
  }

  function currentTextValue(meta){
    return meta.lines.map(l => l.textContent).join("\n");
  }

  function applyTextValue(meta, newValue){
    const newLines = newValue.split("\n");
    meta.lines.forEach((lineEl, i) => {
      lineEl.textContent = i < newLines.length ? newLines[i] : "";
    });
    // linhas extras digitadas além do número original de tspans são anexadas
    // à última linha existente (o rótulo não ganha novas linhas na estrutura do SVG)
    if(newLines.length > meta.lines.length && meta.lines.length){
      const extra = newLines.slice(meta.lines.length).join(" ");
      const last = meta.lines[meta.lines.length - 1];
      last.textContent = (last.textContent + " " + extra).trim();
    }
  }

  function renderTextPanel(){
    textList.innerHTML = "";
    if(!textMeta.length){
      textList.innerHTML = '<div class="empty-state"><span class="glyph">✎</span><p>Este mapa não tem rótulos de texto dentro das camadas editáveis (ex: nomes de estados, cidades).</p></div>';
      return;
    }
    textMeta.forEach(meta => textList.appendChild(renderTextRow(meta)));
    updateFooter();
  }

  function renderTextRow(meta){
    const row = document.createElement("div");
    row.className = "text-row" + (meta.uid === selectedTextUid ? " selected" : "") + (meta.visible ? "" : " dimmed");
    row.dataset.uid = meta.uid;

    const ctx = document.createElement("div");
    ctx.className = "context";
    const ctxLabel = document.createElement("span");
    ctxLabel.textContent = meta.contextLabel;
    ctx.appendChild(ctxLabel);

    const actions = document.createElement("span");
    const btnHide = document.createElement("button");
    btnHide.className = "icon-btn";
    btnHide.textContent = meta.visible ? "◉ ocultar" : "◎ mostrar";
    btnHide.onclick = (e) => { e.stopPropagation(); toggleTextVisibility(meta); };
    const btnDelete = document.createElement("button");
    btnDelete.className = "icon-btn";
    btnDelete.textContent = "✕ excluir";
    btnDelete.onclick = (e) => { e.stopPropagation(); deleteText(meta); };
    actions.appendChild(btnHide);
    actions.appendChild(btnDelete);
    ctx.appendChild(actions);
    row.appendChild(ctx);

    const preview = document.createElement("div");
    preview.className = "preview";
    const val = currentTextValue(meta);
    preview.textContent = val.replace(/\n/g, " · ") || "(vazio)";
    row.appendChild(preview);

    row.onclick = () => selectText(meta.uid, true);

    if(meta.uid === selectedTextUid){
      row.appendChild(renderTextEditor(meta));
    }

    return row;
  }

  function renderTextEditor(meta){
    const box = document.createElement("div");
    box.className = "text-editor";
    box.onclick = (e) => e.stopPropagation();

    const textarea = document.createElement("textarea");
    textarea.value = currentTextValue(meta);
    textarea.addEventListener("input", () => {
      applyTextValue(meta, textarea.value);
      drawSelectionBox(meta);
      // atualiza só a prévia, sem re-renderizar o editor inteiro (perderia o foco)
      const previewEl = box.closest(".text-row").querySelector(".preview");
      if(previewEl) previewEl.textContent = textarea.value.replace(/\n/g," · ") || "(vazio)";
    });
    box.appendChild(textarea);

    // tamanho da fonte
    const fontRow = document.createElement("div");
    fontRow.className = "field-row";
    const fontLabel = document.createElement("label");
    fontLabel.textContent = "Fonte";
    const fontInput = document.createElement("input");
    fontInput.type = "number";
    fontInput.min = "1";
    fontInput.step = "0.5";
    fontInput.value = currentFontSize(meta.el);
    fontInput.addEventListener("input", () => {
      meta.el.style.fontSize = fontInput.value + "px";
    });
    fontRow.appendChild(fontLabel);
    fontRow.appendChild(fontInput);
    box.appendChild(fontRow);

    // posição fina (só quando o elemento tem x/y próprios, não é texto sobre path curvo)
    if(meta.el.hasAttribute("x") && meta.el.hasAttribute("y")){
      const posRow = document.createElement("div");
      posRow.className = "field-row";
      const posLabel = document.createElement("label");
      posLabel.textContent = "Posição";
      const nudge = document.createElement("div");
      nudge.className = "nudge-grid";
      const step = 2;
      const mk = (label, dx, dy) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.onclick = () => { nudgeText(meta, dx, dy); };
        return b;
      };
      nudge.appendChild(document.createElement("span"));
      nudge.appendChild(mk("↑", 0, -step));
      nudge.appendChild(document.createElement("span"));
      nudge.appendChild(mk("←", -step, 0));
      nudge.appendChild(mk("•", 0, 0));
      nudge.appendChild(mk("→", step, 0));
      posRow.appendChild(posLabel);
      posRow.appendChild(nudge);
      box.appendChild(posRow);
    }

    const actionsRow = document.createElement("div");
    actionsRow.className = "text-editor-actions";
    const btnClose = document.createElement("button");
    btnClose.textContent = "Concluir";
    btnClose.onclick = () => selectText(null);
    actionsRow.appendChild(btnClose);
    box.appendChild(actionsRow);

    return box;
  }

  function currentFontSize(t){
    const style = t.getAttribute("style") || "";
    const m = style.match(/font-size:\s*([\d.]+)px/);
    if(m) return m[1];
    const attr = t.getAttribute("font-size");
    if(attr) return parseFloat(attr) || 10;
    return 10;
  }

  function nudgeText(meta, dx, dy){
    const x = parseFloat(meta.el.getAttribute("x")) || 0;
    const y = parseFloat(meta.el.getAttribute("y")) || 0;
    meta.el.setAttribute("x", (x + dx).toFixed(2));
    meta.el.setAttribute("y", (y + dy).toFixed(2));
    // tspans sem x/y próprio herdam do <text> pai automaticamente
    meta.el.querySelectorAll("tspan").forEach(ts => {
      if(ts.hasAttribute("x")){
        ts.setAttribute("x", (parseFloat(ts.getAttribute("x")) + dx).toFixed(2));
      }
      if(ts.hasAttribute("y")){
        ts.setAttribute("y", (parseFloat(ts.getAttribute("y")) + dy).toFixed(2));
      }
    });
    drawSelectionBox(meta);
  }

  function toggleTextVisibility(meta){
    meta.visible = !meta.visible;
    meta.el.style.display = meta.visible ? "" : "none";
    renderTextPanel();
  }

  function deleteText(meta){
    meta.el.remove();
    textMeta = textMeta.filter(m => m.uid !== meta.uid);
    if(selectedTextUid === meta.uid){ selectedTextUid = null; clearSelectionBox(); }
    renderTextPanel();
    showToast("Rótulo excluído.");
  }

  function selectText(uid, scrollIntoView){
    selectedTextUid = uid;
    renderTextPanel();
    const meta = textMeta.find(m => m.uid === uid);
    if(meta){
      drawSelectionBox(meta);
      if(scrollIntoView){
        const row = textList.querySelector(`[data-uid="${uid}"]`);
        if(row) row.scrollIntoView({ block:"nearest" });
      }
    } else {
      clearSelectionBox();
    }
  }

  function ensureSelectionLayer(){
    if(selectionLayer && selectionLayer.ownerDocument === svgDoc) return selectionLayer;
    selectionLayer = svgDoc.createElementNS("http://www.w3.org/2000/svg", "g");
    selectionLayer.setAttribute("id", "atlasSelectionOverlay");
    svgRoot.appendChild(selectionLayer);
    return selectionLayer;
  }

  function drawSelectionBox(meta){
    const layer = ensureSelectionLayer();
    layer.innerHTML = "";
    try{
      const bbox = meta.el.getBBox();
      const pad = Math.max(bbox.height * 0.15, 1);
      const rect = svgDoc.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("class", "atlas-selection-box");
      rect.setAttribute("x", bbox.x - pad);
      rect.setAttribute("y", bbox.y - pad);
      rect.setAttribute("width", bbox.width + pad*2);
      rect.setAttribute("height", bbox.height + pad*2);
      layer.appendChild(rect);
    }catch(e){ /* elemento oculto/sem bbox — ignora silenciosamente */ }
  }

  function clearSelectionBox(){
    if(selectionLayer) selectionLayer.innerHTML = "";
  }

  // clique no próprio mapa seleciona o texto (sem atrapalhar o arrastar/pan)
  stage.addEventListener("click", (e) => {
    if(activeTab !== "texts") return;
    const textEl = e.target.closest ? e.target.closest("text, tspan") : null;
    if(!textEl) return;
    const targetText = textEl.tagName.toLowerCase() === "tspan" ? textEl.closest("text") : textEl;
    const meta = textMeta.find(m => m.el === targetText);
    if(meta) selectText(meta.uid, true);
  });

  function addNewLabel(){
    if(!svgRoot) return;
    const container = findLayerContainer(svgDoc);
    // reaproveita um grupo de rótulos existente, se houver; senão cria um novo
    let group = Array.from(container.children).find(g =>
      g.tagName.toLowerCase() === "g" && /label/i.test(g.getAttribute("id") || "")
    );
    let isNewLayer = false;
    if(!group){
      group = svgDoc.createElementNS("http://www.w3.org/2000/svg", "g");
      group.setAttribute("id", "customLabels");
      container.appendChild(group);
      isNewLayer = true;
    }

    // posiciona o novo rótulo no centro da área visível atual, convertendo
    // o centro da tela para coordenadas do SVG usando o pan/zoom vigente
    const rect = mainCanvas.getBoundingClientRect();
    const screenCx = rect.left + rect.width/2;
    const screenCy = rect.top + rect.height/2;
    const svgPoint = screenToSvgPoint(screenCx, screenCy);

    const text = svgDoc.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", svgPoint.x.toFixed(1));
    text.setAttribute("y", svgPoint.y.toFixed(1));
    text.style.fontSize = "10px";
    text.style.fill = "#3e3e4b";
    text.textContent = "Novo rótulo";
    group.appendChild(text);

    if(isNewLayer){
      layerMeta.push({
        id: "customLabels", el: group, label: "Rótulos personalizados",
        color: "#3e3e4b", count: 1, visible: true, open: false, children: []
      });
      renderPanel();
    }

    buildTextMeta();
    const newMeta = textMeta.find(m => m.el === text);
    renderTextPanel();
    if(newMeta) selectText(newMeta.uid, true);
    showToast("Rótulo adicionado — edite o texto na barra lateral.");
  }

  function screenToSvgPoint(clientX, clientY){
    const rect = mainCanvas.getBoundingClientRect();
    const x = (clientX - rect.left - panzoom.x) / panzoom.scale;
    const y = (clientY - rect.top - panzoom.y) / panzoom.scale;
    return { x, y };
  }

  btnAddLabel.onclick = addNewLabel;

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
        selectedTextUid = null;
        buildTextMeta();
        renderTextPanel();
        btnExport.disabled = false;
        btnAll.disabled = false;
        btnNone.disabled = false;
        btnAddLabel.disabled = false;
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

    // remove o retângulo de destaque de seleção usado só na edição em tela
    const cloneSelectionOverlay = clone.querySelector("#atlasSelectionOverlay");
    if(cloneSelectionOverlay) cloneSelectionOverlay.remove();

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
