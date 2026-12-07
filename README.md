# Mimon Review Blog

A personal blog for long-form writing about books, movies, games, music, other media, and everyday life. The app has a React/Vite frontend, a Python FastAPI backend, PostgreSQL storage, optional image uploads, and a small password-gated publishing page.

Choose Book, Movie, Game, Music, or Other for a rated review with an optional release year. Choose Blog for a post without a rating or release year. Every type supports an optional JPEG, PNG, WEBP, or GIF image up to 3 MB. Copy an image and paste it into the image area or body editor to attach it as the post picture, or use the file picker. The selected image is previewed before saving; pasting a new image replaces the selected picture. Ordinary text pastes into the body as usual. Existing posts are preserved by the automatic database migration on backend startup. Blank release years remain blank after restarting the backend.

## Backend

Start PostgreSQL with Docker:

```powershell
docker compose up -d postgres
```

Then start the API:

```powershell
cd backend
python -m pip install -r requirements.txt
$env:DATABASE_URL="host=127.0.0.1 port=5433 dbname=reviewblog user=reviewblog password=reviewblog"
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

The API runs at `http://localhost:8000` by default. Reviews are stored in PostgreSQL. Cover images are stored in `backend/uploads` and served from `/uploads`.

The Docker database uses:

```text
database: reviewblog
username: reviewblog
password: reviewblog
port: 5432
host port: 5433
```

The backend creates the `reviews` table automatically on startup.

On Windows, if `uvicorn.exe` is blocked by Application Control, use `python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000` instead.

If port `8000` is already occupied or Windows reports `WinError 10013`, either stop the process using that port or run the backend on another port:

```bash
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8001
```

If you use a different backend port, start the frontend with `VITE_API_BASE_URL` pointing at it.

To stop the Docker database:

```powershell
docker compose down
```

To delete the database contents and start fresh:

```powershell
docker compose down -v
```

For deployment, set `DATABASE_URL` to your hosted PostgreSQL connection string. Render, Railway, Fly.io, Neon, Supabase, and similar providers all expose a PostgreSQL URL you can use here.

## Frontend

```bash
cd frontend
npm install
npm run dev
```

The frontend runs at `http://localhost:5173` by default and calls the backend at `http://localhost:8000`. To use a different API URL, set `VITE_API_BASE_URL`.

## Admin

Open `http://localhost:5173/admin` and enter the admin password:

```text
reviewblog2025
```

The same password is required by the backend in the `X-Admin-Password` header for publishing, editing, and deleting reviews.

## Deployment Note

PostgreSQL handles post data. Images use the backend filesystem by default locally. Set `IMAGE_STORAGE=database` to store and serve images through PostgreSQL instead; this is also the default on Vercel. Database image storage suits a small personal blog; for a large image library, use object storage instead. Local filesystem mode needs a persistent disk in production.

## Vercel Backend Deployment

Use two Vercel projects from this repository: one rooted at `backend`, and one rooted at `frontend`.

### 1. Prepare hosted PostgreSQL

Create a hosted PostgreSQL database, for example through the Vercel Marketplace. Copy its public connection URL, including the provider's SSL settings (usually `sslmode=require`). A local Docker URL or a provider's internal-only hostname cannot be reached from Vercel. Use the provider's pooled URL if available.

### 2. Import the backend

Push the code to GitHub, then import the repository into Vercel with:

```text
Root Directory: backend
Framework Preset: FastAPI (auto-detected)
Build Command: leave the default; do not add uvicorn
Output Directory: leave the default
```

The existing `main.py` exports `app`, and `requirements.txt` declares the dependencies. Vercel detects these without an `api/` wrapper or rewrite configuration. `backend/.python-version` selects Python 3.12. Vercel runs the API as a function, so there is no Start Command.

Set backend environment variables before deploying:

```text
DATABASE_URL=postgresql://<user>:<password>@<public-host>/<database>?sslmode=require
ADMIN_PASSWORD=<your own strong password>
CORS_ORIGINS=https://<your-frontend>.vercel.app
IMAGE_STORAGE=database
```

Keep `ADMIN_PASSWORD` and `DATABASE_URL` in the backend project only. Do not put the admin password in a `VITE_` variable: those variables are exposed in the browser bundle. `CORS_ORIGINS` accepts comma-separated exact origins, with no trailing slash. If the frontend URL is not known yet, update this value and redeploy the backend after creating the frontend.

Deploy, then open `https://<your-backend>.vercel.app/reviews` and `/docs`. The first request initializes or migrates the tables. The database user needs permission to create tables and alter the existing schema. If the browser frontend receives a Vercel login page rather than JSON, check Deployment Protection: the production API must be reachable by readers. Admin write endpoints still require your password.

### 3. Connect the frontend

Import the same repository as another Vercel project, with root directory `frontend` and the Vite defaults (`npm run build`, output `dist`). Set:

```text
VITE_API_BASE_URL=https://<your-backend>.vercel.app
```

Use no trailing slash. Deploy the frontend, update backend `CORS_ORIGINS` to its final URL, and redeploy the backend. Redeploy the frontend whenever its `VITE_API_BASE_URL` changes.

### 4. Verify posts and pictures

Open `/admin` on the frontend and enter the backend `ADMIN_PASSWORD`. Publish a game review, a blog without a picture, and a blog with a picture. Check filtering, editing, image removal, and deletion. Redeploy the backend and confirm uploaded pictures still load: in database mode they persist in PostgreSQL.

Existing files in `backend/uploads` are not automatically moved to PostgreSQL. Before switching an existing site to database mode, back up the files and re-upload the images on the affected posts. Existing post text remains in the database; moving to a different database requires a separate database export/import.

Images are capped at 3 MB to leave room for multipart fields under Vercel's 4.5 MB request limit. Keep the full request below that platform limit, including the Markdown body. No `UPLOAD_DIR` setting is needed on Vercel.

Official references: [FastAPI on Vercel](https://vercel.com/docs/frameworks/backend/fastapi), [function limits](https://vercel.com/docs/functions/limitations).

## Render Deployment

This project deploys cleanly on Render as three resources:

1. Render Postgres database
2. FastAPI Web Service
3. React Static Site

### 1. Push the project to GitHub

Render deploys from a Git repository. Push this folder to a GitHub repo before creating services.

### 2. Create the Postgres database

In Render, create a new PostgreSQL database. Copy its internal database URL for the backend's `DATABASE_URL` environment variable.

### 3. Create the FastAPI backend

Create a new Web Service from the same GitHub repo.

Use these settings:

```text
Root Directory: backend
Language: Python 3
Build Command: pip install -r requirements.txt
Start Command: uvicorn main:app --host 0.0.0.0 --port $PORT
```

Add these environment variables:

```text
DATABASE_URL=<your Render Postgres internal database URL>
ADMIN_PASSWORD=<a password you choose>
CORS_ORIGINS=https://<your-frontend-site>.onrender.com
UPLOAD_DIR=/opt/render/project/src/backend/uploads
```

Attach a persistent disk to the backend service:

```text
Mount Path: /opt/render/project/src/backend/uploads
Size: 1 GB
```

Deploy the backend, then copy its public URL, for example:

```text
https://your-backend.onrender.com
```

### 4. Create the React frontend

Create a new Static Site from the same GitHub repo.

Use these settings:

```text
Root Directory: frontend
Build Command: npm install && npm run build
Publish Directory: dist
```

Add these environment variables:

```text
VITE_API_BASE_URL=https://<your-backend-service>.onrender.com
```

Add a rewrite rule for React Router:

```text
Source: /*
Destination: /index.html
Action: Rewrite
```

Deploy the frontend.

### 5. Update backend CORS

After the frontend deploys, copy the frontend URL and update the backend's `CORS_ORIGINS` value:

```text
CORS_ORIGINS=https://<your-frontend-site>.onrender.com
```

Redeploy the backend.

## Vercel Frontend + Railway Backend Deployment

This is the lowest-cost polished setup:

1. Railway hosts FastAPI, PostgreSQL, and persistent cover uploads.
2. Vercel hosts the React/Vite frontend.

### 1. Push the project to GitHub

Both Railway and Vercel deploy from GitHub. Push this folder to a GitHub repository first.

### 2. Create the Railway project

In Railway:

1. Create a new project.
2. Add a PostgreSQL database service.
3. Add a service from your GitHub repo for the backend.

For the backend service, use:

```text
Root Directory: backend
Build Command: python -m pip install -r requirements.txt
Start Command: python -m uvicorn main:app --host 0.0.0.0 --port $PORT
```

Add these backend variables:

```text
DATABASE_URL=${{Postgres.DATABASE_URL}}
ADMIN_PASSWORD=<a password you choose>
CORS_ORIGINS=https://temporary.invalid
UPLOAD_DIR=/data/uploads
```

Attach a Railway volume to the backend service:

```text
Mount Path: /data
```

Then open the backend service's Networking settings and generate a public Railway domain. Your backend URL will look like:

```text
https://your-backend.up.railway.app
```

Check:

```text
https://your-backend.up.railway.app/reviews
```

It should return `[]`.

### 3. Create the Vercel frontend

In Vercel:

1. Import the same GitHub repo.
2. Set the project root directory to `frontend`.
3. Use the Vite defaults:

```text
Build Command: npm run build
Output Directory: dist
Install Command: npm install
```

Add this frontend environment variable:

```text
VITE_API_BASE_URL=https://your-backend.up.railway.app
```

Deploy the frontend. The included `frontend/vercel.json` file rewrites React Router routes back to `index.html`.

### 4. Update Railway CORS

After Vercel deploys, copy the Vercel production URL and update the Railway backend variable:

```text
CORS_ORIGINS=https://your-frontend.vercel.app
```

Redeploy the Railway backend.

### 5. Test the deployed app

Open:

```text
https://your-frontend.vercel.app
```

Then:

```text
https://your-frontend.vercel.app/admin
```

Enter the `ADMIN_PASSWORD` you set in Railway. Publish a review, upload a cover, edit it, and delete it once to confirm the full production flow.
