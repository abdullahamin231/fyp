# Reviewer web application. Built from the repository root: docker build -f apps/web/Dockerfile .
FROM node:24-slim
WORKDIR /app
COPY . .
RUN npm ci
# The public Supabase settings are compiled into the browser bundle, so they are build arguments.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
RUN npm run build --workspace @unify/web
ENV NODE_ENV=production
CMD ["npm", "run", "start", "--workspace", "@unify/web"]
