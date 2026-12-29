# Documentação do IrrigaTON

O IrrigaTON decide sozinho quando regar cada área de uma fazenda. Sensores de umidade e de pH do solo mandam leituras por MQTT. Uma API em .NET junta as leituras de umidade de cada irrigador e consulta a previsão de chuva do Open-Meteo. Com isso, ela manda o irrigador ligar ou esperar e confirma cada comando com o próprio aparelho. Um painel em Angular mostra tudo ao vivo e permite regar com um toque.

## Para quem usa

- [Guia de uso (PDF)](guia-de-uso.pdf): como subir o sistema e operar o painel, tela a tela.

## Para quem desenvolve

| Documento | O que tem |
| --- | --- |
| [Arquitetura](arquitetura.md) | As peças e as redes Docker, os fluxos principais, o modelo de dados e as decisões de projeto |
| [Contrato MQTT](mqtt.md) | Tópicos, conteúdo das mensagens e o que um aparelho de verdade precisa fazer para entrar na fazenda |
| [API HTTP](api.md) | Cada rota, com exemplos de pedido e de resposta, os erros e os eventos em tempo real |
| [Regra e agendamentos](regras.md) | A ordem de decisão da regra automática, os agendamentos e o caminho de um comando |
| [Painel](painel.md) | Como o app Angular é montado: estado, tempo real, telas e tema |
| [Configuração](configuracao.md) | Variáveis do `.env` e opções do `appsettings.json` |
| [Desenvolvimento](desenvolvimento.md) | Rodar fora do Docker, testes, migrações e a organização das pastas |

O [README da raiz](../README.md) traz o resumo do projeto e o jeito mais curto de rodar.

## Gerar o PDF de novo

O guia é uma página HTML com as telas do painel em [guia/](guia/). Ele usa a fonte do painel, lida de `frontend/node_modules`: rode `npm install` no `frontend` antes, ou o PDF sai com a fonte do sistema. Depois de mudar o texto ou as imagens, gere o PDF com o Edge, na raiz do projeto:

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --user-data-dir="$env:TEMP\irrigaton-pdf" --allow-file-access-from-files --no-pdf-header-footer --virtual-time-budget=5000 --print-to-pdf="$PWD\docs\guia-de-uso.pdf" "file:///$((Resolve-Path docs\guia\guia.html) -replace '\\','/')"
```

O comando volta antes de o PDF ficar pronto: ele aparece uns segundos depois. O `--user-data-dir` separado evita que o comando se junte a um Edge já aberto, e o `--allow-file-access-from-files` deixa a página carregar a fonte de outra pasta. As capturas de tela são da demonstração, com o painel em 1280×860 e sem a faixa que avisa que é uma demonstração. A da entrada é do sistema instalado.
