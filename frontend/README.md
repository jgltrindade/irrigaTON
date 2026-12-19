# Painel do IrrigaTON

App Angular que mostra o vaso, a umidade em tempo real, os comandos da bomba e as decisões da regra. Recebe tudo da API por Server-Sent Events.

Como rodar, o que ele mostra e como testar: veja a seção "Painel" no [README do projeto](../README.md#painel).

| Pasta | O que tem |
| --- | --- |
| `src/app/dados` | Acesso à API, o estado do painel (signals) e a junção de cada evento novo com o que já está na tela |
| `src/app/componentes` | O vaso, o gráfico, o controle da bomba e as listas de comandos e decisões |
