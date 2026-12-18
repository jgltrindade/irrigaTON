using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Comandos;

/// <summary>Corpo do POST de um comando manual. A ação aceita "ligar" ou "desligar", sem diferenciar maiúsculas.</summary>
public record PedidoDeComando(AcaoDaBomba Acao, int? DuracaoSegundos);
