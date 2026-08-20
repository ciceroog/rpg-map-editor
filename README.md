# Atlas — Editor de Camadas para Mapas

Ferramenta web para carregar mapas em SVG exportados do [Azgaar's Fantasy Map Generator](https://azgaar.github.io/Fantasy-Map-Generator/), organizar seus elementos em camadas, visualizar com zoom/pan e exportar um novo SVG contendo apenas as camadas selecionadas.

Roda inteiramente no navegador (sem servidor, sem build) — pensada para ser hospedada no GitHub Pages. Esta versão é a fusão dos dois protótipos anteriores: a identidade visual e a exportação vêm do "Atlas", o pan/zoom (com pinch-zoom e throttling via `requestAnimationFrame`) vem do "RPG Map Viewer".

## Estrutura do projeto

```
atlas/
├── index.html
├── css/
│   └── style.css
└── js/
    └── app.js
```

## Funcionalidades

- **Upload por arquivo ou arrastar-e-soltar** de qualquer `.svg` exportado do FMG — via `FileReader`, sem depender de servidor (funciona abrindo `index.html` direto).
- **Detecção automática de camadas**: lê a estrutura real do arquivo (`<g id="...">` dentro do grupo `viewbox`) em vez de depender de uma lista fixa, então funciona com qualquer combinação de opções marcadas na hora de exportar do FMG.
- **Sub-camadas**: grupos com múltiplos elementos nomeados dentro (ex.: estradas/trilhas/rotas marítimas dentro de "Rotas") aparecem expansíveis.
- **Visualização com zoom e pan**: scroll para zoom (centrado no cursor), arrastar para navegar, botões +/− e "ajustar à tela". No toque, um dedo move e dois dedos fazem pinch-zoom. As transformações são aplicadas via `requestAnimationFrame`, o que evita travamentos em mapas grandes.
- **Exportação seletiva**: gera um novo `.svg` contendo só as camadas marcadas, preservando toda a estrutura interna do arquivo (`defs`, máscaras, gradientes, `viewBox`).

## Como usar

1. Abra o `index.html` (localmente, com duplo clique, ou pela URL do GitHub Pages — não precisa de servidor).
2. Carregue um mapa exportado como SVG pelo FMG (arraste o arquivo ou use o botão "Carregar SVG").
3. No painel à esquerda, marque/desmarque as camadas que quer manter. Clique na seta ao lado de uma camada para ver suas sub-camadas.
4. Navegue com scroll (zoom), arrastar (pan) ou pinça no toque; o botão ⤢ reenquadra o mapa na tela.
5. Clique em "Exportar SVG" para baixar um novo arquivo contendo apenas o que está marcado.

## Publicando no GitHub Pages

1. Suba a pasta `atlas/` (ou seu conteúdo) para a raiz do repositório, ou para a pasta configurada como fonte do Pages.
2. Faça commit e push.
3. Ative o GitHub Pages nas configurações do repositório.
4. A ferramenta estará disponível na URL padrão do Pages (`https://<usuario>.github.io/<repositorio>/`).

## Estrutura técnica

- **Parsing**: o SVG carregado é lido com `DOMParser` e mantido em memória (`svgDoc`) como fonte de verdade para exportação; o que aparece na tela é o próprio elemento vivo, com pan/zoom aplicados via CSS `transform` (não altera o conteúdo).
- **Identificação de camadas**: a ferramenta procura o grupo `<g id="viewbox">` (onde o FMG agrupa o conteúdo visual do mapa) e lista seus filhos diretos como camadas de topo. Grupos de suporte (`filters`, `deftemp`, `featurePaths`) são ignorados na interface, mas permanecem no arquivo pois outras camadas dependem deles (máscaras de oceano/terra, gradientes etc.).
- **Sub-camadas**: quando um grupo de topo contém mais de um subgrupo nomeado (ex. `routes` → `roads`, `trails`, `searoutes`), esses subgrupos viram itens expansíveis.
- **Nomes amigáveis**: há um dicionário de tradução para os ids mais comuns do FMG; ids não reconhecidos recebem um nome formatado automaticamente a partir do próprio id (editável em `LABELS`, no topo de `js/app.js`).
- **Pan/zoom**: throttled com `requestAnimationFrame` para não travar em SVGs com muitos elementos; suporta mouse (arrastar + scroll) e toque (um dedo = pan, dois dedos = pinch-zoom).
- **Exportação**: clona o documento original (não a versão exibida em tela, para não carregar os transforms de zoom/pan), remove os nós correspondentes às camadas desmarcadas e serializa o resultado com `XMLSerializer`.

## Histórico

Este projeto nasceu da fusão de dois protótipos:
- **Atlas** (versão single-file): trouxe a identidade visual (dourado/azul-marinho) e a lógica de exportação seletiva.
- **RPG Map Viewer**: trouxe a estrutura em pastas e as correções de pan/zoom (upload real via `FileReader`, throttling com `requestAnimationFrame`, pinch-zoom no toque).

## Limitações conhecidas

- Arquivos muito grandes (mapas com alto nível de detalhe, dezenas de MB) podem deixar o pan/zoom mais pesado, já que todo o SVG é renderizado ao vivo pelo navegador.
- A detecção de camadas depende da estrutura padrão gerada pelo FMG (`<g id="viewbox">` contendo grupos nomeados). SVGs editados manualmente ou exportados de outra ferramenta podem não ser reconhecidos da mesma forma.
- O export gera apenas `.svg`; não há exportação para PNG ou outros formatos rasterizados nesta versão.

## Possíveis evoluções futuras

- Exportar também como PNG/raster.
- Reordenar camadas (mudar a ordem de empilhamento).
- Renomear/agrupar camadas manualmente.
- Salvar presets de combinações de camadas (ex. "só político", "só físico").
