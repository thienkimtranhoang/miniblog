from datetime import datetime, timezone
import os
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from database import (
    create_review,
    delete_review,
    get_review,
    get_site_view_count,
    increment_site_view_count,
    init_db,
    list_reviews,
    set_review_heart,
    update_review,
    store_image,
    get_image,
    delete_image,
)


ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "reviewblog2025")
BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(BASE_DIR / "uploads")))
ALLOWED_CATEGORIES = {"book", "movie", "game", "music", "other", "blog"}
IMAGE_STORAGE = os.getenv("IMAGE_STORAGE", "database" if os.getenv("VERCEL") else "local")
if IMAGE_STORAGE not in {"local", "database"}:
    raise RuntimeError("IMAGE_STORAGE must be local or database")
MAX_IMAGE_BYTES = 3 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
    if origin.strip()
]


if IMAGE_STORAGE == "local":
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Review Blog API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if IMAGE_STORAGE == "local":
    app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
else:
    @app.get("/uploads/{filename}")
    def read_image(filename: str):
        stored = get_image(filename)
        if stored is None:
            raise HTTPException(status_code=404, detail="Image not found")
        return Response(content=bytes(stored["contents"]), media_type=stored["content_type"],
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.on_event("startup")
def startup():
    init_db()


def require_admin_password(x_admin_password: str | None):
    if x_admin_password != ADMIN_PASSWORD:
        raise HTTPException(status_code=401, detail="Invalid admin password")


@app.post("/admin/session")
def verify_admin_session(x_admin_password: str | None = Header(None, alias="X-Admin-Password")):
    require_admin_password(x_admin_password)
    return {"ok": True}


def normalize_category(category: str):
    normalized = category.strip().lower()
    if normalized not in ALLOWED_CATEGORIES:
        raise HTTPException(status_code=400, detail="Category must be book, movie, game, music, other, or blog")
    return normalized


def normalize_rating(rating: int):
    if rating < 1 or rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
    return rating


def normalize_year(year: int):
    if year < 0 or year > 9999:
        raise HTTPException(status_code=400, detail="Year must be between 0 and 9999")
    return year


def clean_required_text(value: str, field_name: str):
    cleaned = value.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail=f"{field_name} is required")
    return cleaned


def normalize_post(title, year, category, rating, excerpt, body):
    category = normalize_category(category)
    if category != "blog" and (year is None or rating is None):
        raise HTTPException(status_code=400, detail="Year and rating are required for reviews")
    return dict(
        title=clean_required_text(title, "Title"),
        year=None if category == "blog" else normalize_year(year),
        category=category,
        rating=None if category == "blog" else normalize_rating(rating),
        excerpt=clean_required_text(excerpt, "Excerpt"),
        body=clean_required_text(body, "Post body"),
    )


def delete_cover_file(cover_url: str | None):
    if cover_url and cover_url.startswith("/uploads/"):
        if IMAGE_STORAGE == "database":
            delete_image(Path(cover_url).name)
            return
        cover_path = UPLOAD_DIR / Path(cover_url).name
        if cover_path.exists():
            cover_path.unlink()


async def save_cover_image(cover: UploadFile | None):
    if cover is None or not cover.filename:
        return None

    if cover.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Cover image must be JPEG, PNG, WEBP, or GIF")

    original_name = Path(cover.filename).name
    extension = Path(original_name).suffix.lower()
    if extension not in {".jpg", ".jpeg", ".png", ".webp", ".gif"}:
        extension = ".jpg"

    filename = f"{uuid4().hex}{extension}"
    destination = UPLOAD_DIR / filename
    contents = await cover.read(MAX_IMAGE_BYTES + 1)
    if not contents or len(contents) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Image must be nonempty and at most 3 MB")
    if IMAGE_STORAGE == "database":
        store_image(filename, cover.content_type, contents)
    else:
        destination.write_bytes(contents)
    return f"/uploads/{filename}"


@app.get("/reviews")
def read_reviews():
    return list_reviews()


@app.get("/site-views")
def read_site_views():
    return {"views": get_site_view_count()}


@app.post("/site-views")
def record_site_view():
    return {"views": increment_site_view_count()}


@app.get("/reviews/{review_id}")
def read_review(review_id: int):
    review = get_review(review_id)
    if review is None:
        raise HTTPException(status_code=404, detail="Review not found")
    return review


@app.post("/reviews/{review_id}/heart")
def heart_review(review_id: int):
    review = set_review_heart(review_id, True)
    if review is None:
        raise HTTPException(status_code=404, detail="Review not found")
    return {"id": review_id, "hearts_count": review["hearts_count"]}


@app.delete("/reviews/{review_id}/heart")
def unheart_review(review_id: int):
    review = set_review_heart(review_id, False)
    if review is None:
        raise HTTPException(status_code=404, detail="Review not found")
    return {"id": review_id, "hearts_count": review["hearts_count"]}


@app.post("/reviews", status_code=201)
async def publish_review(
    title: str = Form(...),
    year: int | None = Form(None),
    category: str = Form(...),
    rating: int | None = Form(None),
    excerpt: str = Form(...),
    body: str = Form(...),
    cover: UploadFile | None = File(None),
    x_admin_password: str | None = Header(None, alias="X-Admin-Password"),
):
    require_admin_password(x_admin_password)

    fields = normalize_post(title, year, category, rating, excerpt, body)
    cover_url = await save_cover_image(cover)
    created_at = datetime.now(timezone.utc).isoformat()

    try:
        return create_review(**fields, cover_url=cover_url, created_at=created_at)
    except Exception:
        delete_cover_file(cover_url)
        raise


@app.put("/reviews/{review_id}")
async def edit_review(
    review_id: int,
    title: str = Form(...),
    year: int | None = Form(None),
    category: str = Form(...),
    rating: int | None = Form(None),
    excerpt: str = Form(...),
    body: str = Form(...),
    remove_cover: bool = Form(False),
    cover: UploadFile | None = File(None),
    x_admin_password: str | None = Header(None, alias="X-Admin-Password"),
):
    require_admin_password(x_admin_password)

    existing = get_review(review_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Review not found")

    fields = normalize_post(title, year, category, rating, excerpt, body)
    new_cover_url = await save_cover_image(cover)
    next_cover_url = existing.get("cover_url")

    if new_cover_url:
        next_cover_url = new_cover_url
    elif remove_cover:
        next_cover_url = None

    try:
        updated = update_review(review_id=review_id, **fields, cover_url=next_cover_url)
    except Exception:
        delete_cover_file(new_cover_url)
        raise
    if existing.get("cover_url") != next_cover_url:
        delete_cover_file(existing.get("cover_url"))
    return updated


@app.delete("/reviews/{review_id}")
def remove_review(
    review_id: int,
    x_admin_password: str | None = Header(None, alias="X-Admin-Password"),
):
    require_admin_password(x_admin_password)

    deleted = delete_review(review_id)
    if deleted is None:
        raise HTTPException(status_code=404, detail="Review not found")

    delete_cover_file(deleted.get("cover_url"))

    return {"ok": True, "deleted_id": review_id}
