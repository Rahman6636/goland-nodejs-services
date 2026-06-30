FROM node:24-alpine

WORKDIR /app/user-service

# Copy dependency manifests first so Docker can cache npm install.
COPY user-service/package*.json ./

RUN npm ci --omit=dev

WORKDIR /app

# Copy shared gRPC contract and user-service source code.
COPY proto ./proto
COPY user-service ./user-service

WORKDIR /app/user-service

EXPOSE 3000

# Start the Node.js HTTP service.
CMD ["npm", "start"]
