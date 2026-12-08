FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY backend/src/RoomManagement.Domain/RoomManagement.Domain.csproj backend/src/RoomManagement.Domain/
COPY backend/src/RoomManagement.Business/RoomManagement.Business.csproj backend/src/RoomManagement.Business/
COPY backend/src/RoomManagement.Data/RoomManagement.Data.csproj backend/src/RoomManagement.Data/
COPY backend/src/RoomManagement.API/RoomManagement.API.csproj backend/src/RoomManagement.API/

RUN dotnet restore backend/src/RoomManagement.API/RoomManagement.API.csproj

COPY backend/src/ backend/src/
RUN dotnet publish backend/src/RoomManagement.API/RoomManagement.API.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080

COPY --from=build /app/publish ./

ENTRYPOINT ["sh", "-c", "ASPNETCORE_URLS=http://0.0.0.0:${PORT:-8080} exec dotnet RoomManagement.API.dll"]
