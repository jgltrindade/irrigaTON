namespace IrrigaTon.Api.Mqtt;

public class MqttOpcoes
{
    public string Host { get; init; } = "localhost";
    public int Porta { get; init; } = 1883;
    public string ClientId { get; init; } = "irrigaton-api";
}
