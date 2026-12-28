# El panel compilado, servido por nginx, que además reenvía /api, /storage y
# el WebSocket de Reverb: así todo va por un solo dominio, como en desarrollo
# con el proxy de Vite, y no hay CORS que configurar.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# La clave pública de Reverb va dentro del bundle; el host, el puerto y el
# esquema se toman de la página (ver lib/tiempoReal.ts).
ARG VITE_REVERB_APP_KEY
ENV VITE_REVERB_APP_KEY=$VITE_REVERB_APP_KEY
RUN npm run build

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
