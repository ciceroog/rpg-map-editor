# RPG Map Viewer — Visualizador de Mapa em Camadas

Visualizador estático (HTML/CSS/JS puro, sem dependências) para mapas SVG
exportados do [Azgaar's Fantasy Map Generator](https://azgaar.github.io/Fantasy-Map-Generator/).
Permite ligar/desligar camadas (oceano, rios, territórios, rotas, ícones etc.),
com pan (arrastar) e zoom.

## Estrutura do projeto

```
rpg-map-viewer/
├── index.html          # página principal
├── css/
│   └── style.css       # tema visual
├── js/
│   └── app.js           # lógica de camadas, pan e zoom
└── assets/
    └── map.svg          # o mapa (troque por qualquer SVG do Azgaar)
```

## Como rodar localmente

Como o script carrega o SVG via `fetch`, é preciso servir os arquivos por
HTTP (abrir o `index.html` direto pelo `file://` não funciona por causa de
CORS). Qualquer servidor simples resolve:

```bash
cd rpg-map-viewer
python3 -m http.server 8000
# depois abra http://localhost:8000
```

## Como publicar no GitHub Pages

1. Crie um repositório novo no GitHub (ex: `rpg-map-viewer`)
2. Suba os arquivos deste projeto para a branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Visualizador de mapa em camadas"
   git branch -M main
   git remote add origin https://github.com/SEU_USUARIO/rpg-map-viewer.git
   git push -u origin main
   ```
3. No repositório, vá em **Settings > Pages**
4. Em **Source**, selecione a branch `main` e a pasta `/root`
5. Salve — o GitHub vai gerar uma URL do tipo:
   `https://SEU_USUARIO.github.io/rpg-map-viewer/`

## Trocar o mapa

Basta substituir `assets/map.svg` por outro export do Azgaar. O visualizador
detecta automaticamente quais camadas existem no arquivo — se um grupo
(por exemplo `ice` ou `lakes`) não existir no novo mapa, o item correspondente
simplesmente não aparece na barra lateral.

Para adicionar novas camadas ao painel (caso o Azgaar mude os nomes dos
grupos em versões futuras), edite o array `LAYER_CONFIG` no início do
arquivo `js/app.js`.

## Próximos passos (fora do escopo desta versão)

- Edição de anotações sobre o mapa
- Múltiplos mapas / galeria
- Exportar seleção de camadas como novo SVG
