# Local demo image only (deploy/local-demo). Unlike the production image it includes dev/ (the local launcher and fixtures) and no
# photo model: the stack uses the demo's fixture photo verifier. Never deploy this image.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY assets ./assets
COPY data ./data
COPY dev ./dev
RUN node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22||(a===22&&b<18)) { console.error('node '+process.versions.node+' is too old (need 22.18+)'); process.exit(1) }"
ENV NODE_ENV=development
USER node
EXPOSE 8090
CMD ["node", "dev/local-stack.ts"]
