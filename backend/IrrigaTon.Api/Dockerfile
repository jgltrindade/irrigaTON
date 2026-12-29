FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY IrrigaTon.Api.csproj .
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release --no-restore -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
RUN mkdir /chaves && chown $APP_UID /chaves
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "IrrigaTon.Api.dll"]
