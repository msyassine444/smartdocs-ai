import { useEffect, useRef, useState } from "react";
import {
  FileText,
  FolderOpen,
  LayoutDashboard,
  Search,
  Plus,
  Sparkles,
  Sun,
  Moon,
  Languages,
  Settings,
  LifeBuoy,
  ShieldAlert,
  ShieldCheck,
  LogOut,
  ChevronDown,
  Menu,
  X,
  Star,
  Cpu,
  ScanText
} from "lucide-react";

function getDocId(doc) {
  return doc ? String(doc._id || doc.id || "") : "";
}

function getFileExt(name = "") {
  const m = String(name).match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toUpperCase() : "DOC";
}

export default function Navbar({
  lang,
  t,
  onToggleLang,
  theme,
  onToggleTheme,
  user,
  viewMode,
  onChangeView,
  docs,
  selectedDoc,
  onSelectDoc,
  pinnedIds,
  onTogglePin,
  docQuery,
  onChangeDocQuery,
  busy,
  onUploadClick,
  ocrMode,
  onToggleOcr,
  onOpenPricing,
  onOpenAccount,
  onOpenSupport,
  onOpenAdmin,
  onOpenPrivacy,
  onLogout,
  searchInputRef
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const searchWrapRef = useRef(null);
  const userMenuRef = useRef(null);

  const isEn = lang === "en";
  const quota = user?.quota || {};
  const dailyUsed = quota.dailyAiUsed ?? 0;
  const dailyLimit = quota.dailyAiLimit ?? 50;
  const selectedId = getDocId(selectedDoc);

  const quickResults = (() => {
    const q = docQuery.trim().toLowerCase();
    const list = q
      ? docs.filter((d) => (d.originalName || "").toLowerCase().includes(q))
      : [...docs];

    list.sort((a, b) => {
      const aPin = pinnedIds.includes(getDocId(a)) ? 1 : 0;
      const bPin = pinnedIds.includes(getDocId(b)) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    return list.slice(0, 7);
  })();

  useEffect(() => {
    function handleOutside(e) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    }
    function handleKey(e) {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setUserMenuOpen(false);
        setMobileDrawerOpen(false);
        setMobileSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  function pickDoc(doc) {
    onSelectDoc(doc);
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setMobileDrawerOpen(false);
  }

  const planLabel =
    user.plan === "business"
      ? t.planBusiness
      : user.plan === "pro"
        ? t.planPro
        : t.planFree;

  return (
    <>
      <header className="kick-navbar">
        <div className="kick-navbar-inner">
          {/* Start: Brand + Main Navigation Tabs */}
          <div className="kick-nav-start">
            <button
              type="button"
              className="kick-brand-btn"
              onClick={() => onChangeView(selectedDoc ? "chat" : "docs")}
            >
              <span className="kick-logo-badge" aria-hidden="true">
                <span className="kick-logo-core" />
              </span>
              <span className="kick-brand-text">
                SmartDocs
                <span className="kick-ai-pill">AI</span>
              </span>
            </button>

            <nav className="kick-nav-links" aria-label="Main navigation">
              <button
                type="button"
                className={`kick-nav-link ${viewMode === "chat" ? "active" : ""}`}
                onClick={() => onChangeView("chat")}
              >
                <FileText size={15} />
                <span>{t.chatTab}</span>
              </button>

              <button
                type="button"
                className={`kick-nav-link ${viewMode === "docs" ? "active" : ""}`}
                onClick={() => onChangeView("docs")}
              >
                <FolderOpen size={15} />
                <span>{t.docsTab}</span>
                <span className="kick-count-pill">{docs.length}</span>
              </button>

              <button
                type="button"
                className={`kick-nav-link ${viewMode === "dashboard" ? "active" : ""}`}
                onClick={() => onChangeView("dashboard")}
              >
                <LayoutDashboard size={15} />
                <span>{t.dashboardTab}</span>
              </button>
            </nav>
          </div>

          {/* Center: Kick-style Live Search */}
          <div className="kick-nav-center" ref={searchWrapRef}>
            <div className={`kick-search-box ${searchOpen ? "focused" : ""}`}>
              <Search size={15} className="kick-search-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={docQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  onChangeDocQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={t.searchDocs}
                aria-label={t.searchDocs}
              />
              {docQuery ? (
                <button
                  type="button"
                  className="kick-search-clear"
                  onClick={() => onChangeDocQuery("")}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              ) : (
                <kbd className="kick-kbd" aria-hidden="true">/</kbd>
              )}
            </div>

            {searchOpen && (
              <div className="kick-search-dropdown" role="listbox">
                <div className="kick-dropdown-head">
                  <span>
                    {docQuery.trim()
                      ? `${quickResults.length} ${isEn ? "results" : "نتائج"}`
                      : isEn
                        ? "Quick Switch Documents"
                        : "انتقال سريع للمستندات"}
                  </span>
                  <button
                    type="button"
                    className="kick-text-link"
                    onClick={() => {
                      setSearchOpen(false);
                      onChangeView("docs");
                    }}
                  >
                    {isEn ? "View all" : "عرض الكل"}
                  </button>
                </div>

                {!docs.length ? (
                  <div className="kick-dropdown-empty">{t.noDocsYet}</div>
                ) : !quickResults.length ? (
                  <div className="kick-dropdown-empty">{t.noSearchMatches}</div>
                ) : (
                  <div className="kick-dropdown-list">
                    {quickResults.map((doc) => {
                      const id = getDocId(doc);
                      const isPinned = pinnedIds.includes(id);
                      const isActive = id === selectedId;
                      return (
                        <div
                          key={id}
                          className={`kick-dropdown-item ${isActive ? "active" : ""}`}
                        >
                          <button
                            type="button"
                            className="kick-dropdown-pick"
                            onClick={() => pickDoc(doc)}
                          >
                            <span className="kick-ext-tag">{getFileExt(doc.originalName)}</span>
                            <span className="kick-dropdown-name">{doc.originalName}</span>
                            <span className="kick-dropdown-meta">
                              {doc.pageCount > 0 ? `${doc.pageCount} ${isEn ? "p" : "ص"}` : ""}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`kick-pin-mini ${isPinned ? "pinned" : ""}`}
                            title={isPinned ? t.unpinDoc : t.pinDoc}
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePin(id);
                            }}
                          >
                            <Star size={13} fill={isPinned ? "currentColor" : "none"} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* End: Actions, OCR, Quota, Theme, Lang, Profile */}
          <div className="kick-nav-end">
            <button
              type="button"
              className={`kick-ocr-pill desktop-only ${ocrMode ? "active" : ""}`}
              onClick={onToggleOcr}
              title={t.ocrTooltip}
            >
              <ScanText size={14} />
              <span>OCR</span>
            </button>

            <button
              type="button"
              className="kick-upload-cta"
              disabled={busy}
              onClick={onUploadClick}
            >
              <Plus size={16} strokeWidth={2.5} />
              <span className="desktop-only">{busy ? t.uploadingBtn : t.newDocument}</span>
              <span className="mobile-only">{t.uploadBtnShort}</span>
            </button>

            <button
              type="button"
              className="kick-quota-pill desktop-only"
              onClick={onOpenAccount}
              title={t.dailyQuotaLabel}
            >
              <Cpu size={13} />
              <bdi dir="ltr">{dailyUsed}/{dailyLimit}</bdi>
            </button>

            <button
              type="button"
              className="kick-icon-pill mobile-only"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label={t.searchDocs}
            >
              <Search size={17} />
            </button>

            <button
              type="button"
              className="kick-icon-pill desktop-only"
              onClick={onToggleTheme}
              title={theme === "dark" ? t.lightMode : t.darkMode}
              aria-label={theme === "dark" ? t.lightMode : t.darkMode}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              className="kick-lang-btn desktop-only"
              onClick={onToggleLang}
              title="AR / EN"
            >
              <Languages size={14} />
              <span>{t.langName}</span>
            </button>

            {/* User Profile Dropdown (Desktop) */}
            <div className="kick-user-wrap desktop-only" ref={userMenuRef}>
              <button
                type="button"
                className="kick-user-trigger"
                onClick={() => setUserMenuOpen((v) => !v)}
                aria-expanded={userMenuOpen}
              >
                <span className="kick-avatar">
                  {user.name?.[0]?.toUpperCase() || "U"}
                  <span className="kick-online-dot" aria-hidden="true" />
                </span>
                <span className="kick-user-meta">
                  <b>{user.name}</b>
                  <small className={user.plan !== "free" ? "pro" : ""}>{planLabel}</small>
                </span>
                <ChevronDown size={14} className="kick-chevron" />
              </button>

              {userMenuOpen && (
                <div className="kick-user-menu">
                  <div className="kick-user-menu-head">
                    <div className="kick-avatar lg">{user.name?.[0]?.toUpperCase() || "U"}</div>
                    <div className="kick-user-menu-info">
                      <b>{user.name}</b>
                      <small>{user.email}</small>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`kick-menu-plan ${user.plan !== "free" ? "pro" : ""}`}
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenPricing();
                    }}
                  >
                    <span>
                      <Sparkles size={14} /> {planLabel}
                    </span>
                    <span className="kick-menu-plan-cta">
                      {user.plan !== "free" ? t.activeBadge : t.upgrade}
                    </span>
                  </button>

                  <div className="kick-menu-divider" />

                  <button
                    type="button"
                    className="kick-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenAccount();
                    }}
                  >
                    <Settings size={15} />
                    <span>{t.accountSettings}</span>
                  </button>

                  <button
                    type="button"
                    className="kick-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenSupport();
                    }}
                  >
                    <LifeBuoy size={15} />
                    <span>{t.supportBtn}</span>
                  </button>

                  {["support", "moderator", "admin", "super_admin", "owner"].includes(user.role) && (
                    <button
                      type="button"
                      className="kick-menu-item accent"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenAdmin();
                      }}
                    >
                      <ShieldAlert size={15} />
                      <span>{t.adminBtn}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="kick-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenPrivacy();
                    }}
                  >
                    <ShieldCheck size={15} />
                    <span>{t.privacyTerms}</span>
                  </button>

                  <div className="kick-menu-divider" />

                  <button
                    type="button"
                    className="kick-menu-item danger"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout();
                    }}
                  >
                    <LogOut size={15} />
                    <span>{t.logout}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Mobile Menu Button */}
            <button
              type="button"
              className="kick-icon-pill mobile-only"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={t.menuBtn}
            >
              <Menu size={19} />
            </button>
          </div>
        </div>

        {/* Mobile Sub-Navigation Tabs Strip */}
        <div className="kick-mobile-subnav mobile-only">
          <button
            type="button"
            className={`kick-mobile-tab ${viewMode === "chat" ? "active" : ""}`}
            onClick={() => onChangeView("chat")}
          >
            <FileText size={14} />
            <span>{t.chatTab}</span>
          </button>
          <button
            type="button"
            className={`kick-mobile-tab ${viewMode === "docs" ? "active" : ""}`}
            onClick={() => onChangeView("docs")}
          >
            <FolderOpen size={14} />
            <span>{t.docsTab}</span>
            <span className="kick-count-pill">{docs.length}</span>
          </button>
          <button
            type="button"
            className={`kick-mobile-tab ${viewMode === "dashboard" ? "active" : ""}`}
            onClick={() => onChangeView("dashboard")}
          >
            <LayoutDashboard size={14} />
            <span>{t.dashboardTab}</span>
          </button>
        </div>

        {/* Mobile Expandable Search Panel */}
        {mobileSearchOpen && (
          <div className="kick-mobile-search-panel mobile-only">
            <div className="kick-search-box focused">
              <Search size={15} className="kick-search-icon" />
              <input
                type="search"
                autoFocus
                value={docQuery}
                onChange={(e) => onChangeDocQuery(e.target.value)}
                placeholder={t.searchDocs}
              />
              <button
                type="button"
                className="kick-search-clear"
                onClick={() => setMobileSearchOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            {docs.length > 0 && (
              <div className="kick-dropdown-list mobile">
                {quickResults.map((doc) => {
                  const id = getDocId(doc);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`kick-dropdown-pick ${id === selectedId ? "active" : ""}`}
                      onClick={() => pickDoc(doc)}
                    >
                      <span className="kick-ext-tag">{getFileExt(doc.originalName)}</span>
                      <span className="kick-dropdown-name">{doc.originalName}</span>
                    </button>
                  );
                })}
                {!quickResults.length && (
                  <div className="kick-dropdown-empty">{t.noSearchMatches}</div>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      {/* Mobile Slide-Over Drawer (Account, OCR, Settings, Theme, Lang) */}
      {mobileDrawerOpen && (
        <div className="kick-drawer-backdrop" onClick={() => setMobileDrawerOpen(false)}>
          <aside className="kick-mobile-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="kick-drawer-head">
              <div className="kick-brand-btn">
                <span className="kick-logo-badge" aria-hidden="true">
                  <span className="kick-logo-core" />
                </span>
                <span className="kick-brand-text">
                  SmartDocs
                  <span className="kick-ai-pill">AI</span>
                </span>
              </div>
              <button
                type="button"
                className="kick-icon-pill"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="kick-drawer-user">
              <div className="kick-avatar lg">
                {user.name?.[0]?.toUpperCase() || "U"}
                <span className="kick-online-dot" />
              </div>
              <div className="kick-user-menu-info">
                <b>{user.name}</b>
                <small>{user.email}</small>
              </div>
            </div>

            <button
              type="button"
              className={`kick-menu-plan ${user.plan !== "free" ? "pro" : ""}`}
              onClick={() => {
                setMobileDrawerOpen(false);
                onOpenPricing();
              }}
            >
              <span>
                <Sparkles size={14} /> {planLabel}
              </span>
              <span className="kick-menu-plan-cta">
                {user.plan !== "free" ? t.activeBadge : t.upgrade}
              </span>
            </button>

            <div className="kick-drawer-stats">
              <div>
                <small>{t.dailyQuotaLabel}</small>
                <b dir="ltr">{dailyUsed} / {dailyLimit}</b>
              </div>
              <div>
                <small>{t.documentsCount}</small>
                <b dir="ltr">{docs.length}</b>
              </div>
            </div>

            <div className="kick-drawer-toggles">
              <button
                type="button"
                className={`kick-drawer-toggle-btn ${ocrMode ? "active" : ""}`}
                onClick={onToggleOcr}
              >
                <ScanText size={16} />
                <span>{t.ocrToggle}</span>
              </button>

              <button
                type="button"
                className="kick-drawer-toggle-btn"
                onClick={onToggleTheme}
              >
                {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                <span>{theme === "dark" ? t.lightMode : t.darkMode}</span>
              </button>

              <button
                type="button"
                className="kick-drawer-toggle-btn"
                onClick={onToggleLang}
              >
                <Languages size={16} />
                <span>{t.langName}</span>
              </button>
            </div>

            <div className="kick-drawer-links">
              <button
                type="button"
                className="kick-menu-item"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onOpenAccount();
                }}
              >
                <Settings size={16} />
                <span>{t.accountSettings}</span>
              </button>

              <button
                type="button"
                className="kick-menu-item"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onOpenSupport();
                }}
              >
                <LifeBuoy size={16} />
                <span>{t.supportBtn}</span>
              </button>

              {["support", "moderator", "admin", "super_admin", "owner"].includes(user.role) && (
                <button
                  type="button"
                  className="kick-menu-item accent"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    onOpenAdmin();
                  }}
                >
                  <ShieldAlert size={16} />
                  <span>{t.adminBtn}</span>
                </button>
              )}

              <button
                type="button"
                className="kick-menu-item"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onOpenPrivacy();
                }}
              >
                <ShieldCheck size={16} />
                <span>{t.privacyTerms}</span>
              </button>

              <button
                type="button"
                className="kick-menu-item danger"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onLogout();
                }}
              >
                <LogOut size={16} />
                <span>{t.logout}</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
