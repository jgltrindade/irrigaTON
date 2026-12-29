#!/usr/bin/env bash
# Confere o sistema rodando no Docker, pelo mesmo caminho de quem usa: o painel (nginx) e o broker.
# Espera um .env com MQTT_APARELHOS=sensor_ci. É usado pelo workflow testes.yml.
set -euo pipefail

painel="http://127.0.0.1:8080"
sessao="$(mktemp)"
trap 'rm -f "$sessao"' EXIT

valor() { grep "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '\r'; }
codigo() { curl -s -o /dev/null -w '%{http_code}' "$@" || true; }
fazenda() { curl -sf -b "$sessao" "$painel/api/fazenda"; }

# esperar "o que" segundos comando...
esperar() {
  local oque="$1" ate=$((SECONDS + $2))
  shift 2
  until "$@"; do
    if [ "$SECONDS" -ge "$ate" ]; then echo "FALHOU: $oque"; exit 1; fi
    sleep 2
  done
  echo "ok: $oque"
}

negar() { ! "$@"; }

api_no_ar() { [ "$(codigo "$painel/api/acesso")" = 401 ]; }
entrar() {
  jq -n --arg usuario "$(valor PAINEL_USUARIO)" --arg senha "$(valor PAINEL_SENHA)" '{$usuario, $senha}' |
    curl -sf -o /dev/null -c "$sessao" -H 'Content-Type: application/json' -d @- "$painel/api/entrar"
}
com_sessao() { [ "$(codigo -b "$sessao" "$painel/api/acesso")" = 200 ]; }
lendo() { fazenda | jq -e '[.sensores[] | select(.online and .ultimaLeituraEm != null)] | length >= 5' > /dev/null; }
tem_sensor() { fazenda | jq -e --arg id "$1" 'any(.sensores[]; .id == $id)' > /dev/null; }

no_broker() { docker compose exec -T mosquitto "$@"; }
publicar() { no_broker mosquitto_pub -V 5 -q 1 -h 127.0.0.1 "$@"; }

esperar "sem entrar, a API responde 401 pelo painel" 180 api_no_ar
esperar "a senha do .env entra" 10 entrar
esperar "com a sessão, a API responde" 10 com_sessao
esperar "a API e os sensores simulados se falam pelo broker" 90 lendo

senha="$(no_broker sh /mosquitto/config/entrada.sh senha sensor_ci | tr -d '\r')"
esperar "sem senha, o broker recusa" 1 negar publicar -t irrigacao/sensores/sensor_ci/status -m online
esperar "com a senha errada, o broker recusa" 1 negar publicar -u sensor_ci -P errada -t irrigacao/sensores/sensor_ci/status -m online

# Um aparelho falando por outro: a mensagem não pode chegar à API. A segunda, dele mesmo, chega;
# como vem depois, quando ela aparece a primeira já teria aparecido.
publicar -u sensor_ci -P "$senha" -t irrigacao/sensores/invasor/status -m online || true
publicar -u sensor_ci -P "$senha" -t irrigacao/sensores/sensor_ci/status -m online
esperar "um aparelho novo com a própria senha aparece no cadastro" 20 tem_sensor sensor_ci
esperar "um aparelho não fala por outro" 1 negar tem_sensor invasor

# O grep para na primeira linha e derruba o resto do cano: vale o que ele achou, não o código de saída
ouvindo() { [ -n "$(no_broker timeout 15 sh /mosquitto/config/entrada.sh ouvir | grep -m1 telemetria || true)" ]; }
esperar "dá para ver as mensagens passando" 1 ouvindo

docker compose up -d --force-recreate api > /dev/null 2>&1
esperar "recriar a API não derruba a sessão" 60 com_sessao

echo "Tudo certo."
