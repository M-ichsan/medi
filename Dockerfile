FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

# user "node" (uid 1000) = user yang dipakai Hugging Face Spaces; aplikasi tidak perlu jalan sebagai root
COPY --chown=node:node . .
USER node

ENV NODE_ENV=production
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||7860)+'/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "server.js"]
