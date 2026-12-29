# El portal. No tiene dependencias: basta con Node y los ficheros.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY web ./web
COPY cuerpos ./cuerpos
ENV JUGUETERIA_DATOS=/datos JUGUETERIA_ESCUCHA=0.0.0.0
USER node
EXPOSE 4600
CMD ["node", "server/index.js"]
