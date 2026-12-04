import { useMemo, useState } from "react";
import {
  FileText,
  Image as ImageIcon,
  FileCode2,
  Search,
  Plus,
  Star,
  Trash2,
  Pencil,
  Eye,
  MessageSquare,
  LayoutGrid,
  List as ListIcon,
  UploadCloud,
  ScanText
} from "lucide-react";

function getDocId(doc) {
  return doc ? String(doc._id || doc.id || "") : "";
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function getCategory(doc) {
  const name = (doc?.originalName || "").toLowerCase();
  if (/\.pdf$/i.test(name) || doc?.fileType === "pdf") return "pdf";
  if (/\.docx?$/i.test(name)) return "word";
  if (/\.(png|jpe?g|webp)$/i.test(name) || doc?.fileType === "image") return "image";
  return "text";
}

function getExtBadge(doc) {
  const m = String(doc?.originalName || "").match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toUpperCase() : "DOC";
}

export default function DocumentsLibrary({
  lang,
  t,
  docs,
  selectedId,
  pinnedIds,
  onTogglePin,
  docQuery,
  onChangeDocQuery,
  sortBy,
  onChangeSortBy,
  onSelectDoc,
  onPreviewDoc,
  onRenameDoc,
  onDeleteDoc,
  onUploadClick,
  busy
}) {
  const [typeFilter, setTypeFilter] = useState("all"); // all | pdf | word | image | text | ocr | pinned
  const [layout, setLayout] = useState("grid"); // grid | list
  const isEn = lang === "en";

  const visibleDocs = useMemo(() => {
    const q = docQuery.trim().toLowerCase();
    const list = docs.filter((doc) => {
      if (q && !(doc.originalName || "").toLowerCase().includes(q)) return false;
      const id = getDocId(doc);
      if (typeFilter === "pinned") return pinnedIds.includes(id);
      if (typeFilter === "ocr") {
        return doc.extractionMethod === "gemini-ocr" || doc.extractionMethod === "image-ocr";
      }
      if (typeFilter !== "all") return getCategory(doc) === typeFilter;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "pinned") {
        const aPin = pinnedIds.includes(getDocId(a)) ? 1 : 0;
        const bPin = pinnedIds.includes(getDocId(b)) ? 1 : 0;
        if (aPin !== bPin) return bPin - aPin;
      }
      if (sortBy === "name") {
        return (a.originalName || "").localeCompare(b.originalName || "", isEn ? "en" : "ar");
      }
      if (sortBy === "size") {
        return (Number(b.fileSize) || 0) - (Number(a.fileSize) || 0);
      }
      if (sortBy === "pages") {
        return (Number(b.pageCount) || 0) - (Number(a.pageCount) || 0);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    return list;
  }, [docs, docQuery, typeFilter, sortBy, pinnedIds, isEn]);

  const filterChips = [
    { id: "all", label: t.allTypes },
    { id: "pinned", label: t.pinnedDocs },
    { id: "pdf", label: t.typePdf },
    { id: "word", label: t.typeWord },
    { id: "image", label: t.typeImage },
    { id: "text", label: t.typeText },
    { id: "ocr", label: t.ocrOnly }
  ];

  return (
    <div className="docs-library">
      <div className="docs-lib-head">
        <div>
          <h1>{t.docsLibraryTitle}</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {t.docsLibrarySub}
          </p>
        </div>

        <button
          type="button"
          className="kick-upload-cta lg"
          disabled={busy}
          onClick={onUploadClick}
        >
          <Plus size={17} strokeWidth={2.5} />
          <span>{busy ? t.uploadingBtn : t.newDocument}</span>
        </button>
      </div>

      {/* Controls Strip */}
      <div className="docs-lib-controls">
        <div className="docs-filter-chips" role="tablist">
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={typeFilter === chip.id}
              className={`docs-chip ${typeFilter === chip.id ? "active" : ""}`}
              onClick={() => setTypeFilter(chip.id)}
            >
              {chip.id === "pinned" && <Star size={12} />}
              {chip.id === "ocr" && <ScanText size={12} />}
              <span>{chip.label}</span>
            </button>
          ))}
        </div>

        <div className="docs-lib-tools">
          <div className="docs-lib-search">
            <Search size={14} />
            <input
              type="search"
              value={docQuery}
              onChange={(e) => onChangeDocQuery(e.target.value)}
              placeholder={t.searchDocs}
            />
          </div>

          <select
            className="docs-lib-sort"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value)}
            aria-label="Sort documents"
          >
            <option value="newest">{t.sortNewest}</option>
            <option value="pinned">{t.sortPinned}</option>
            <option value="name">{t.sortName}</option>
            <option value="size">{t.sortSize}</option>
            <option value="pages">{t.sortPages}</option>
          </select>

          <div className="docs-layout-toggle">
            <button
              type="button"
              className={layout === "grid" ? "active" : ""}
              onClick={() => setLayout("grid")}
              title={t.gridView}
              aria-label={t.gridView}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              className={layout === "list" ? "active" : ""}
              onClick={() => setLayout("list")}
              title={t.listView}
              aria-label={t.listView}
            >
              <ListIcon size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {!docs.length ? (
        <div className="docs-empty-card">
          <UploadCloud size={34} />
          <h3>{t.noDocsYet}</h3>
          <p>{t.startSub}</p>
          <button type="button" className="kick-upload-cta lg" onClick={onUploadClick}>
            <Plus size={16} />
            <span>{t.newDocument}</span>
          </button>
        </div>
      ) : !visibleDocs.length ? (
        <div className="docs-empty-card compact">
          <Search size={26} />
          <h3>{t.noSearchMatches}</h3>
        </div>
      ) : (
        <div className={`docs-cards ${layout === "list" ? "list-mode" : ""}`}>
          {visibleDocs.map((doc) => {
            const id = getDocId(doc);
            const isSelected = id === selectedId;
            const isPinned = pinnedIds.includes(id);
            const category = getCategory(doc);
            const isOcr =
              doc.extractionMethod === "gemini-ocr" || doc.extractionMethod === "image-ocr";

            return (
              <article
                key={id}
                className={`doc-card ${isSelected ? "selected" : ""}`}
                onClick={() => onSelectDoc(doc)}
              >
                <div className="doc-card-top">
                  <div className={`doc-type-icon ${category}`}>
                    {category === "image" ? (
                      <ImageIcon size={18} />
                    ) : category === "text" ? (
                      <FileCode2 size={18} />
                    ) : (
                      <FileText size={18} />
                    )}
                    <span>{getExtBadge(doc)}</span>
                  </div>

                  <div className="doc-card-badges">
                    {isOcr && <span className="doc-badge-ocr">OCR</span>}
                    {isSelected && (
                      <span className="doc-badge-active">
                        {isEn ? "Active" : "نشط"}
                      </span>
                    )}
                    <button
                      type="button"
                      className={`doc-pin-btn ${isPinned ? "pinned" : ""}`}
                      title={isPinned ? t.unpinDoc : t.pinDoc}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(id);
                      }}
                    >
                      <Star size={15} fill={isPinned ? "currentColor" : "none"} />
                    </button>
                  </div>
                </div>

                <div className="doc-card-body">
                  <h3 title={doc.originalName}>{doc.originalName}</h3>
                  <div className="doc-card-meta">
                    {doc.pageCount > 0 && (
                      <span>
                        {doc.pageCount} {t.pageWord}
                      </span>
                    )}
                    {doc.wordCount > 0 && (
                      <span>
                        {doc.wordCount.toLocaleString()} {t.wordUnit}
                      </span>
                    )}
                    {doc.fileSize > 0 && <bdi dir="ltr">{formatBytes(doc.fileSize)}</bdi>}
                  </div>
                </div>

                <div className="doc-card-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="doc-card-open"
                    onClick={() => onSelectDoc(doc)}
                  >
                    <MessageSquare size={14} />
                    <span>{t.openChat}</span>
                  </button>

                  <div className="doc-card-icon-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      title={t.textBtn}
                      onClick={() => onPreviewDoc(doc)}
                    >
                      <Eye size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title={isEn ? "Rename" : "إعادة تسمية"}
                      onClick={() => onRenameDoc(doc)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title={isEn ? "Delete" : "حذف"}
                      onClick={() => onDeleteDoc(doc)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
