# Compila o painel e serve os arquivos estáticos com o nginx,
# que também repassa /api para a API (inclusive o fluxo de eventos).
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build

FROM nginx:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/painel/browser /usr/share/nginx/html
EXPOSE 80
