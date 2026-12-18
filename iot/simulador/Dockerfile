# O simulador é um app de arquivo único (simulador.cs): compila no SDK e roda só com o runtime.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY simulador.cs .
RUN dotnet publish simulador.cs -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:10.0
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
ENTRYPOINT ["dotnet", "simulador.dll"]
