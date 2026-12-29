# Imagens para o portfólio

As telas são da [demonstração](https://jgltrindade.github.io/irrigaTON/), com dados fictícios e sem o aviso de que é uma demonstração.

## Capa

| Arquivo | Tamanho | Para quê |
| --- | --- | --- |
| `capa.png` | 2400 × 1260 | Prévia de links e redes sociais |
| `capa-16x10.png` | 2400 × 1500 | A mesma capa, na proporção da galeria do portfólio |
| `capa.html` | | De onde saem as duas |

## Galeria

Em `galeria/`, prontas para a pasta `public/projects` do portfólio: 960 × 600, em WebP.

| Arquivo | Legenda | Texto alternativo |
| --- | --- | --- |
| `irrigaton-capa.webp` | Capa | Capa do IrrigaTON: cubos de terra com plantações, um deles sendo regado, ao lado do nome do projeto |
| `irrigaton-1.webp` | Solos da fazenda | Painel com os solos das estufas, dois deles sendo regados, e a lista do que precisa de atenção |
| `irrigaton-2.webp` | Página de um solo | Estufa do tomate sendo regada, com os gráficos de umidade e de pH dos últimos 30 minutos |
| `irrigaton-3.webp` | No celular | Três telas de celular: os avisos da fazenda, a página inicial com os solos e a previsão de chuva |

## Telas

Em `telas/`: as de computador têm 2880 × 1800 e as de celular, 780 × 1688.

| Arquivo | O que mostra |
| --- | --- |
| `01-fazenda.png` | A página inicial: resumo, próximas horas e solos |
| `02-solos-regando.png` | Dois solos sendo regados e os avisos |
| `03-solo-tomate.png` | A página de um solo, com os sensores numerados e o histórico |
| `04-consumo-de-agua.png` | O consumo de água por setor |
| `05-agendamentos.png` | As regas agendadas |
| `06-cadastro.png` | Setores, solos e aparelhos |
| `07-cadastro-cultura-e-limites.png` | A cultura de um solo e os limites dela |
| `08-solos-tema-escuro.png` | Os solos no tema escuro |
| `09-celular-fazenda.png` | A página inicial no celular |
| `10-celular-regando.png` | Um solo sendo regado, no celular |
| `11-celular-solo.png` | A página de um solo no celular |
| `12-celular-cadastro.png` | O cadastro no celular |
| `13-celular-avisos.png` | O painel com todos os avisos, no celular |
| `14-celular-chuva.png` | O painel da previsão de chuva, no celular |

`celular.html` junta as telas 09, 13 e 14 em 960 × 600: é de onde sai `galeria/irrigaton-3.webp`.

## Gerar a capa de novo

Precisa do `npm ci` em `frontend`, por causa da fonte. Para a versão 16:10, troque o tamanho por `1200,750` e o nome do arquivo.

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --user-data-dir="$env:TEMP\capa" --allow-file-access-from-files --disable-lcd-text --force-device-scale-factor=2 --window-size=1200,630 --screenshot="$PWD\docs\portfolio\capa.png" "$PWD\docs\portfolio\capa.html"
```
