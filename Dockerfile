# Stage 1: Build Vite React frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Run Express backend + serve static frontend
FROM node:20-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm install --omit=dev
COPY backend/ ./
COPY --from=frontend-builder /app/frontend/dist ./public

EXPOSE 3000
CMD ["npm", "start"]


# # Stage 1: Build React frontend
# FROM node:20-alpine AS client-builder

# WORKDIR /app/frontend

# COPY frontend/package*.json ./
# RUN npm install

# COPY frontend/ ./
# RUN npm run build


# # Stage 2: Setup Express backend
# FROM node:20-alpine

# WORKDIR /app

# COPY backend/package*.json ./
# RUN npm install --omit=dev

# COPY backend/ ./

# # Copy frontend production build
# COPY --from=client-builder /app/frontend/dist ./public

# EXPOSE 3000

# CMD ["node", "index.js"]


# # Stage 1: Build React frontend
# FROM node:20-alpine AS client-builder
# WORKDIR /app/client
# COPY client/package*.json ./
# RUN npm install
# COPY client/ ./
# RUN npm run build

# # Stage 2: Setup Express backend & serve built frontend
# FROM node:20-alpine
# WORKDIR /app
# COPY server/package*.json ./
# RUN npm install --omit=dev
# COPY server/ ./
# COPY --from=client-builder /app/client/dist ./public

# EXPOSE 3000
# CMD ["node", "index.js"]