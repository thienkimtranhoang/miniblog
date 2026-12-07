"""API contract tests with in-memory persistence; no PostgreSQL server needed."""
import importlib.util
import io
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient


class PostTests(unittest.TestCase):
    def setUp(self):
        self.db = MagicMock()
        spec = importlib.util.spec_from_file_location("posts_api_test", Path(__file__).with_name("main.py"))
        self.api = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"database": self.db}), patch.dict(
            os.environ, {"IMAGE_STORAGE": "database", "ADMIN_PASSWORD": "test-password"}
        ):
            spec.loader.exec_module(self.api)
        self.db.create_review.side_effect = lambda **fields: {"id": 1, **fields}
        self.db.update_review.side_effect = lambda review_id, **fields: {"id": review_id, **fields}
        self.db.get_review.return_value = {"id": 1, "cover_url": "/uploads/old.png"}
        self.headers = {"X-Admin-Password": "test-password"}
        self.fields = {"title": "A post", "category": "blog", "excerpt": "Summary", "body": "Hello"}
        self.client_context = TestClient(self.api.app)
        self.client = self.client_context.__enter__()
        self.addCleanup(self.client_context.__exit__, None, None, None)

    def publish(self, **overrides):
        return self.client.post("/reviews", data={**self.fields, **overrides}, headers=self.headers)

    def test_blog_without_image_year_or_rating(self):
        response = self.publish()
        self.assertEqual(response.status_code, 201)
        for field in ("year", "rating", "cover_url"):
            self.assertIsNone(response.json()[field])

    def test_review_categories_and_validation(self):
        for category in ("book", "movie", "game", "music", "other"):
            with self.subTest(category=category):
                self.assertEqual(self.publish(category=category, year=2026, rating=4).status_code, 201)
                without_year = self.publish(category=category, rating=4)
                self.assertEqual(without_year.status_code, 201)
                self.assertIsNone(without_year.json()["year"])
                self.assertEqual(self.publish(category=category).status_code, 400)
        self.assertEqual(self.publish(category="invalid").status_code, 400)
        self.assertEqual(self.publish(category="game", year=2026, rating=6).status_code, 400)
        self.assertEqual(self.publish(category="game", year=10000, rating=4).status_code, 400)

    def test_edit_can_clear_release_year(self):
        for year_fields in ({}, {"year": ""}):
            response = self.client.put("/reviews/1", data={**self.fields, "category": "game", "rating": 4, **year_fields},
                                       headers=self.headers)
            self.assertEqual(response.status_code, 200)
            self.assertIsNone(response.json()["year"])
        response = self.publish(category="book", year="not-a-year", rating=4)
        self.assertEqual(response.status_code, 422)

    def test_blog_discards_stale_review_metadata(self):
        response = self.publish(year=2026, rating=4)
        self.assertIsNone(response.json()["year"])
        self.assertIsNone(response.json()["rating"])

    def test_image_roundtrip_and_removal(self):
        image = b"example image bytes"
        response = self.client.post("/reviews", data=self.fields, headers=self.headers,
                                    files={"cover": ("photo.png", io.BytesIO(image), "image/png")})
        self.assertEqual(response.status_code, 201)
        filename = response.json()["cover_url"].split("/")[-1]
        self.db.store_image.assert_called_once_with(filename, "image/png", image)
        self.db.get_image.return_value = {"contents": image, "content_type": "image/png"}
        fetched = self.client.get(response.json()["cover_url"])
        self.assertEqual(fetched.content, image)
        self.assertEqual(fetched.headers["content-type"], "image/png")
        edited = self.client.put("/reviews/1", data={**self.fields, "remove_cover": "true"}, headers=self.headers)
        self.assertEqual(edited.status_code, 200)
        self.assertIsNone(edited.json()["cover_url"])
        self.db.delete_image.assert_called_once_with("old.png")

    def test_invalid_text_does_not_store_upload(self):
        response = self.client.post("/reviews", data={**self.fields, "title": " "}, headers=self.headers,
                                    files={"cover": ("photo.png", b"image", "image/png")})
        self.assertEqual(response.status_code, 400)
        self.db.store_image.assert_not_called()

    def test_bad_and_oversized_uploads(self):
        for data, content_type in ((b"", "image/png"), (b"x", "text/plain"),
                                   (b"x" * (self.api.MAX_IMAGE_BYTES + 1), "image/png")):
            response = self.client.post("/reviews", data=self.fields, headers=self.headers,
                                        files={"cover": ("photo.png", data, content_type)})
            self.assertEqual(response.status_code, 400)
        self.db.store_image.assert_not_called()

    def test_edit_conversion_and_failed_save_preserves_old_image(self):
        response = self.client.put("/reviews/1", data=self.fields, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["rating"])
        self.assertEqual(response.json()["cover_url"], "/uploads/old.png")
        self.db.update_review.side_effect = RuntimeError("database unavailable")
        with self.assertRaises(RuntimeError):
            self.client.put("/reviews/1", data={**self.fields, "remove_cover": "true"}, headers=self.headers)
        self.db.delete_image.assert_not_called()

    def test_unauthorized_and_missing_image(self):
        self.assertEqual(self.client.post("/reviews", data=self.fields).status_code, 401)
        self.db.create_review.assert_not_called()
        self.db.get_image.return_value = None
        self.assertEqual(self.client.get("/uploads/missing.png").status_code, 404)


if __name__ == "__main__":
    unittest.main()
