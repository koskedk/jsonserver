FROM node:20-alpine
WORKDIR /app
RUN npm install json-server@0.17.4
COPY server.js ./
ARG PORT=4000
ENV PORT=${PORT}
EXPOSE ${PORT}
CMD ["node", "server.js"]
