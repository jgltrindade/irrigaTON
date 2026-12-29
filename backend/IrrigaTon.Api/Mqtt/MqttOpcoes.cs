namespace IrrigaTon.Api.Mqtt;

public class MqttOpcoes
{
    public string Host { get; init; } = "localhost";
    public int Porta { get; init; } = 1883;
    public string ClientId { get; init; } = "irrigaton-api";

    public string Usuario { get; init; } = "api";

    /// <summary>A MQTT_SENHA_API do broker. Vem do ambiente ou do user-secrets, nunca do appsettings.</summary>
    public string Senha { get; init; } = "";
}
