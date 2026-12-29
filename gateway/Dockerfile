ARG NODE_IMAGE=node:22.19.0-bookworm-slim
FROM ${NODE_IMAGE}
USER root
WORKDIR /app
COPY *.js ./
COPY lib/ ./lib/
RUN chmod -R a+rX /app
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["node", "server.js"]
