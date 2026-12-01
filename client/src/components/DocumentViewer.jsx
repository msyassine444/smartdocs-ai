import { useEffect, useState } from "react";
import { FileText, X, RefreshCw, Download } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api.js";

export default function DocumentViewer({ doc, onClose }) {
  const [blobUrl, setBlobUrl] = useState("");
  const [textFallback, setTextFallback] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const docId = doc ? String(doc._id || doc.id || "") : "";
  const fileType = doc?.fileType || "pdf";

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    let objectUrl = "";

    setBlobUrl("");
    setTextFallback("");
    setError("");
    setLoading(true);

    async function load() {
      try {
        if (doc?.hasBinary && (fileType === "pdf" || fileType === "image")) {
          const r = await apiClient.get(`/documents/${docId}/file`, {
            responseType: "blob"
          });
          if (cancelled) return;
          objectUrl = URL.createObjectURL(r.data);
          setBlobUrl(objectUrl);
        } else {
          const r = await apiClient.get(`/documents/${docId}`);
          if (cancelled) return;
          setTextFallback(r.data.document?.text || "");
        }
      } catch (e) {
        if (!cancelled) setError(extractErrorMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId, doc?.hasBinary, fileType]);

  if (!doc) return null;

  return (
    <aside className="viewer-pane" aria-label="عارض المستند الأصلي">
      <div className="viewer-head">
        <div className="preview-title-wrap">
          <FileText size={16} />
          <h4>{doc.originalName}</h4>
        </div>
        <div className="viewer-head-actions">
          {blobUrl && (
            <a
              href={blobUrl}
              download={doc.originalName}
              className="icon-btn"
              title="تنزيل الملف الأصلي"
              aria-label="تنزيل الملف الأصلي"
            >
              <Download size={17} />
            </a>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="إغلاق عارض المستند"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="viewer-body">
        {loading && (
          <div className="loading">
            <span className="spinner" />
            جارٍ تحميل المستند…
          </div>
        )}
        {error && <div className="notice error">{error}</div>}
        {!loading && !error && blobUrl && fileType === "pdf" && (
          <iframe src={blobUrl} title={doc.originalName} className="viewer-frame" />
        )}
        {!loading && !error && blobUrl && fileType === "image" && (
          <div className="viewer-img-wrap">
            <img src={blobUrl} alt={doc.originalName} className="viewer-img" />
          </div>
        )}
        {!loading && !error && !blobUrl && textFallback && (
          <pre className="viewer-text">{textFallback}</pre>
        )}
        {!loading && !error && !blobUrl && !textFallback && (
          <div className="viewer-empty">
            <RefreshCw size={14} /> لا يوجد محتوى للعرض.
          </div>
        )}
      </div>
    </aside>
  );
}
