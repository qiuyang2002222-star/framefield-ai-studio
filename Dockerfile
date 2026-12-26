FROM node:22-alpine
WORKDIR /app
COPY docs ./docs
COPY lib ./lib
COPY server.mjs package.json ./
ENV PORT=4173
USER node
EXPOSE 4173
CMD ["node","server.mjs"]
