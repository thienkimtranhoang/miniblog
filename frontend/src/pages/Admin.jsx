import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Link, useNavigate, useParams } from "react-router-dom";
import Navbar from "../components/Navbar.jsx";
import { clipboardImage, imageError, IMAGE_TYPES } from "../imageUpload.js";


const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
const EMPTY_FORM = {
  title: "",
  year: "",
  category: "book",
  rating: 5,
  excerpt: "",
  body: "",
  cover: null,
};


export default function Admin() {
  const { id: editId } = useParams();
  const navigate = useNavigate();
  const isEditing = Boolean(editId);
  const [password, setPassword] = useState("");
  const [adminPassword, setAdminPassword] = useState(() => sessionStorage.getItem("review-admin-password") || "");
  const [gateError, setGateError] = useState("");
  const [unlocked, setUnlocked] = useState(() => Boolean(sessionStorage.getItem("review-admin-password")));
  const [checkingPassword, setCheckingPassword] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const isBlog = form.category === "blog";
  const [currentCoverUrl, setCurrentCoverUrl] = useState("");
  const [removeCover, setRemoveCover] = useState(false);
  const [coverPreview, setCoverPreview] = useState("");
  const [coverError, setCoverError] = useState("");
  const [loadingReview, setLoadingReview] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [status, setStatus] = useState({ type: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!form.cover) {
      setCoverPreview("");
      return;
    }
    const url = URL.createObjectURL(form.cover);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [form.cover]);

  useEffect(() => {
    if (!unlocked || !isEditing) {
      return;
    }

    const controller = new AbortController();

    async function loadReviewForEdit() {
      try {
        setLoadingReview(true);
        setLoadError("");
        setStatus({ type: "", message: "" });
        const response = await fetch(`${API_BASE}/reviews/${editId}`, { signal: controller.signal });
        if (response.status === 404) {
          throw new Error("Review not found");
        }
        if (!response.ok) {
          throw new Error("Could not load this review");
        }
        const review = await response.json();
        setForm({
          title: review.title || "",
          year: review.year == null ? "" : String(review.year),
          category: review.category || "book",
          rating: review.rating || 5,
          excerpt: review.excerpt || "",
          body: review.body || "",
          cover: null,
        });
        setCurrentCoverUrl(review.cover_url || "");
        setRemoveCover(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          setLoadError(err.message || "Could not load this review");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingReview(false);
        }
      }
    }

    loadReviewForEdit();
    return () => controller.abort();
  }, [editId, isEditing, unlocked]);

  useEffect(() => {
    if (!isEditing) {
      setForm(EMPTY_FORM);
      setCurrentCoverUrl("");
      setRemoveCover(false);
      setLoadError("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [isEditing]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function chooseCover(file) {
    if (!file || submitting) return;
    const error = imageError(file);
    setCoverError(error);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (error) return;
    updateField("cover", file);
    setRemoveCover(false);
  }

  function pasteImage(event) {
    const image = clipboardImage(event.clipboardData);
    if (!image) return;
    event.preventDefault();
    chooseCover(image);
  }

  function getCoverSource(coverUrl) {
    if (!coverUrl) {
      return "";
    }
    if (coverUrl.startsWith("http://") || coverUrl.startsWith("https://")) {
      return coverUrl;
    }
    return `${API_BASE}${coverUrl}`;
  }

  async function unlockAdmin() {
    if (!password.trim()) {
      setGateError("Enter the admin password");
      return;
    }

    try {
      setCheckingPassword(true);
      setGateError("");
      const response = await fetch(`${API_BASE}/admin/session`, {
        method: "POST",
        headers: {
          "X-Admin-Password": password,
        },
      });

      if (response.status === 401) {
        throw new Error("Incorrect password");
      }
      if (!response.ok) {
        throw new Error("Could not verify password");
      }

      sessionStorage.setItem("review-admin-password", password);
      setAdminPassword(password);
      setUnlocked(true);
    } catch (err) {
      setGateError(err.message || "Could not verify password");
    } finally {
      setCheckingPassword(false);
    }
  }

  function insertMarkdown(before, after, fallbackText) {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }

    const start = textarea.selectionStart ?? form.body.length;
    const end = textarea.selectionEnd ?? form.body.length;
    const selected = form.body.slice(start, end);
    const innerText = selected || fallbackText;
    const insert = `${before}${innerText}${after}`;
    const nextBody = `${form.body.slice(0, start)}${insert}${form.body.slice(end)}`;

    updateField("body", nextBody);

    requestAnimationFrame(() => {
      textarea.focus();
      const selectionStart = start + before.length;
      const selectionEnd = selectionStart + innerText.length;
      textarea.setSelectionRange(selectionStart, selectionEnd);
    });
  }

  async function submitReview() {
    if (!form.title.trim() || !form.excerpt.trim() || !form.body.trim()) {
      setStatus({ type: "error", message: "Title, excerpt, and body are required." });
      return;
    }
    if (!isBlog && form.year !== "" && (!Number.isInteger(Number(form.year)) || Number(form.year) < 0 || Number(form.year) > 9999)) {
      setStatus({ type: "error", message: "Release year must be a whole number between 0 and 9999, or left blank." });
      return;
    }
    if (!adminPassword) {
      setStatus({ type: "error", message: "Admin session expired. Refresh and enter the password again." });
      return;
    }
    if (form.cover && form.cover.size > 3 * 1024 * 1024) {
      setStatus({ type: "error", message: "Choose an image no larger than 3 MB." });
      return;
    }

    const payload = new FormData();
    payload.append("title", form.title);
    if (!isBlog && String(form.year).trim()) payload.append("year", String(form.year));
    payload.append("category", form.category);
    if (!isBlog) payload.append("rating", String(form.rating));
    payload.append("excerpt", form.excerpt);
    payload.append("body", form.body);
    payload.append("remove_cover", String(removeCover));
    if (form.cover) {
      payload.append("cover", form.cover);
    }

    try {
      setSubmitting(true);
      setStatus({ type: "", message: "" });
      const response = await fetch(isEditing ? `${API_BASE}/reviews/${editId}` : `${API_BASE}/reviews`, {
        method: isEditing ? "PUT" : "POST",
        headers: {
          "X-Admin-Password": adminPassword,
        },
        body: payload,
      });

      if (response.status === 401) {
        throw new Error("Incorrect admin password");
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "Could not publish review");
      }

      const savedReview = await response.json();
      setPreviewOpen(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      if (isEditing) {
        navigate(`/review/${savedReview.id}`);
        return;
      }

      setForm(EMPTY_FORM);
      setRemoveCover(false);
      setCurrentCoverUrl("");
      setStatus({ type: "success", message: "Post published." });
    } catch (err) {
      setStatus({ type: "error", message: err.message || "Could not save review" });
    } finally {
      setSubmitting(false);
    }
  }

  if (!unlocked) {
    return (
      <div className="page-shell">
        <Navbar />
        <main className="admin-gate">
          <div className="gate-panel">
          <h1>{isEditing ? "Edit Post" : "Admin"}</h1>
          <p>Enter the publishing password.</p>
            <input
              autoFocus
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  unlockAdmin();
                }
              }}
              placeholder="Password"
              type="password"
              value={password}
            />
            <button className="primary-button" disabled={checkingPassword} type="button" onClick={unlockAdmin}>
              {checkingPassword ? "Checking..." : "Enter"}
            </button>
            {gateError && <p className="status-line error">{gateError}</p>}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="page-shell">
      <Navbar />

      <main className="admin-page">
        <header className="admin-header">
          <h1>{isEditing ? "Edit Post" : "Publish Post"}</h1>
          <p>{isEditing ? "Revise the saved piece and keep its original date." : "Draft in Markdown, attach a cover if you have one, then publish."}</p>
        </header>

        <section className="admin-panel" onPaste={pasteImage}>
          {loadingReview && <div className="loading-state">Loading review...</div>}

          {loadError && (
            <div className="error-state">
              <h2>Review unavailable.</h2>
              <p>{loadError}</p>
            </div>
          )}

          {!loadingReview && !loadError && (
            <div className="form-grid">
            <label className="field">
              <span>Title</span>
              <input
                onChange={(event) => updateField("title", event.target.value)}
                type="text"
                value={form.title}
              />
            </label>

            {!isBlog && <label className="field">
              <span>Release year (optional)</span>
              <input
                inputMode="numeric"
                max="9999"
                min="0"
                onChange={(event) => updateField("year", event.target.value)}
                step="1"
                type="number"
                value={form.year}
              />
            </label>}

            <label className="field">
              <span>Post type</span>
              <select onChange={(event) => updateField("category", event.target.value)} value={form.category}>
                <option value="book">Book</option>
                <option value="movie">Movie</option>
                <option value="game">Game</option>
                <option value="music">Music</option>
                <option value="other">Other</option>
                <option value="blog">Blog (no rating)</option>
              </select>
            </label>

            {!isBlog && <div className="field">
              <label>Rating</label>
              <div className="star-picker" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    className={`star-button ${value <= form.rating ? "active" : ""}`}
                    key={value}
                    onClick={() => updateField("rating", value)}
                    title={`${value} stars`}
                    type="button"
                  >
                    {value <= form.rating ? "★" : "☆"}
                  </button>
                ))}
              </div>
            </div>}

            <label className="field field-full">
              <span>Excerpt</span>
              <input
                onChange={(event) => updateField("excerpt", event.target.value)}
                type="text"
                value={form.excerpt}
              />
            </label>

            <div className="field field-full">
              <label htmlFor="cover-image">{isBlog ? "Picture (optional, up to 3 MB)" : "Cover image (optional, up to 3 MB)"}</label>
              <div className="image-paste-area" tabIndex={0} aria-label="Paste a post image here" aria-describedby="image-paste-hint">
                <p id="image-paste-hint">Copy an image, click here, and press Ctrl+V (⌘V on Mac), or choose a file below. Pasting an image in the body editor also attaches it as the post picture.</p>
                {coverPreview && <img className="image-paste-preview" src={coverPreview} alt="Selected post picture" />}
                {form.cover && <p className="status-line" role="status">Selected: {form.cover.name || "Clipboard image"}. Ready to save.</p>}
              </div>
              <input
                id="cover-image"
                accept={IMAGE_TYPES.join(",")}
                disabled={submitting}
                onChange={(event) => chooseCover(event.target.files?.[0])}
                ref={fileInputRef}
                type="file"
              />
              {form.cover && <button className="secondary-button" type="button" disabled={submitting} onClick={() => {
                updateField("cover", null);
                setCoverError("");
              }}>Clear selected image</button>}
              {coverError && <p className="status-line error" role="alert">{coverError}</p>}
            </div>

            {isEditing && currentCoverUrl && !form.cover && (
              <div className="field field-full current-cover">
                <span>Current cover</span>
                <img src={getCoverSource(currentCoverUrl)} alt="Current cover" />
                <label className="checkbox-field">
                  <input
                    checked={removeCover}
                    onChange={(event) => {
                      setRemoveCover(event.target.checked);
                      if (event.target.checked && fileInputRef.current) {
                        fileInputRef.current.value = "";
                        updateField("cover", null);
                      }
                    }}
                    type="checkbox"
                  />
                  <span>Remove cover image</span>
                </label>
              </div>
            )}

            <div className="field field-full">
              <label htmlFor="review-body">{isBlog ? "Blog body" : "Review body"}</label>
              <div className="editor-toolbar">
                <button
                  className="toolbar-button"
                  onClick={() => insertMarkdown("**", "**", "bold text")}
                  title="Bold"
                  type="button"
                >
                  B
                </button>
                <button
                  className="toolbar-button"
                  onClick={() => insertMarkdown("*", "*", "italic text")}
                  title="Italic"
                  type="button"
                >
                  I
                </button>
                <button
                  className="toolbar-button"
                  onClick={() => insertMarkdown("> ", "", "quoted passage")}
                  title="Blockquote"
                  type="button"
                >
                  "
                </button>
                <button
                  className="toolbar-button"
                  onClick={() => insertMarkdown("## ", "", "Section heading")}
                  title="Heading"
                  type="button"
                >
                  #
                </button>
                <button
                  className={`toolbar-button ${previewOpen ? "active" : ""}`}
                  onClick={() => setPreviewOpen((open) => !open)}
                  type="button"
                >
                  Preview
                </button>
              </div>
              <textarea
                id="review-body"
                onChange={(event) => updateField("body", event.target.value)}
                ref={textareaRef}
                value={form.body}
              />

              {previewOpen && (
                <div className="preview-panel review-body">
                  <ReactMarkdown>{form.body || "Preview will appear here."}</ReactMarkdown>
                </div>
              )}
            </div>
            </div>
          )}

          <div className="admin-actions">
            {!loadError && (
              <button className="primary-button" disabled={submitting || loadingReview} type="button" onClick={submitReview}>
                {submitting ? "Saving..." : isEditing ? "Save Changes" : "Publish Post"}
              </button>
            )}
            {isEditing && (
              <Link className="secondary-button" to={`/review/${editId}`}>
                Cancel
              </Link>
            )}
            {status.message && <p className={`status-line ${status.type}`}>{status.message}</p>}
          </div>
        </section>
      </main>
    </div>
  );
}
