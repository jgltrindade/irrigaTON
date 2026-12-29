#!/bin/sh
# Prepara o broker: gera o arquivo de senhas e inicia o mosquitto.
#
#   sh entrada.sh              inicia o broker (é o que o compose faz)
#   sh entrada.sh senha ID     mostra a senha do aparelho ID, para gravar nele
#   sh entrada.sh ouvir        mostra as mensagens passando
#   sh entrada.sh comandar ID JSON    manda um comando direto ao irrigador ID, sem a API
#
# Cada aparelho tem a própria senha, calculada do segredo e do id dele. Assim, a senha
# que está num aparelho não serve para outro, e só o segredo precisa ser guardado.
set -eu

: "${MQTT_SENHA_API:?defina MQTT_SENHA_API no .env}"
: "${MQTT_SEGREDO_DOS_APARELHOS:?defina MQTT_SEGREDO_DOS_APARELHOS no .env}"

SENHAS="${SENHAS:-/mosquitto/senhas}"

# A mesma conta está no simulador.cs
senha_do_aparelho() {
  printf '%s:%s' "$MQTT_SEGREDO_DOS_APARELHOS" "$1" | sha256sum | cut -c1-32
}

conferir_id() {
  case "$1" in
    '' | api | manutencao | *[!A-Za-z0-9_-]*)
      echo "Id de aparelho inválido: '$1'. Use letras, números, hífen e sublinhado; 'api' e 'manutencao' são reservados." >&2
      exit 1
      ;;
  esac
}

case "${1:-}" in
  senha)
    conferir_id "${2:-}"
    senha_do_aparelho "$2"
    exit 0
    ;;
  ouvir)
    exec mosquitto_sub -h 127.0.0.1 -u manutencao -P "$(senha_do_aparelho manutencao)" -v -t 'irrigacao/#'
    ;;
  comandar)
    conferir_id "${2:-}"
    exec mosquitto_pub -h 127.0.0.1 -u manutencao -P "$(senha_do_aparelho manutencao)" -q 1 \
      -t "irrigacao/irrigadores/$2/comando" -m "${3:?falta o comando em JSON}"
    ;;
esac

aparelho() {
  conferir_id "$1"
  echo "$1:$(senha_do_aparelho "$1")"
}

umask 077
{
  # Quem usa os comandos "ouvir" e "comandar" deste arquivo
  echo "manutencao:$(senha_do_aparelho manutencao)"

  # Os aparelhos da fazenda simulada, com os ids que o simulador usa
  irrigadores="${SIMULADOR_IRRIGADORES:-5}"
  sensores=$((irrigadores * ${SIMULADOR_SENSORES:-2}))
  i=1
  while [ "$i" -le "$irrigadores" ]; do
    aparelho "$(printf 'irrigador-%02d' "$i")"
    aparelho "$(printf 'ph-%02d' "$i")"
    i=$((i + 1))
  done
  i=1
  while [ "$i" -le "$sensores" ]; do
    aparelho "$(printf 'sensor-%02d' "$i")"
    i=$((i + 1))
  done

  # E os de verdade: MQTT_APARELHOS=sensor_a3,irrigador_b1
  for id in $(echo "${MQTT_APARELHOS:-}" | tr ',' ' '); do
    aparelho "$id"
  done
} > "$SENHAS"

# Troca as senhas pelos hashes, no próprio arquivo. A da API entra depois, sozinha,
# porque é escolhida por uma pessoa e pode ter ":", que o arquivo usa como separador.
mosquitto_passwd -U "$SENHAS"
mosquitto_passwd -b "$SENHAS" api "$MQTT_SENHA_API"
echo "Broker com $(wc -l < "$SENHAS") usuários"

unset MQTT_SENHA_API MQTT_SEGREDO_DOS_APARELHOS
exec /docker-entrypoint.sh /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
