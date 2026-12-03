import React, { useState } from "react";
import { Copy, Check } from "lucide-react";

function renderInline(text) {
  const parts = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length ? parts : text;
}

function isTableRow(line) {
  return line.startsWith("|") && line.endsWith("|") && line.includes("|");
}

function isSeparatorRow(line) {
  return /^\|[\s:-]+\|[\s|:-]*$/.test(line);
}

function parseTableCells(line) {
  return line
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

function CodeBlock({ code, language, lang = "ar" }) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="md-code-block">
      <div className="md-code-toolbar">
        <span className="md-code-language">{language || (lang === "en" ? "Code" : "كود")}</span>
        <button type="button" className="md-code-copy" onClick={copyCode} aria-label={copied ? (lang === "en" ? "Code copied" : "تم نسخ الكود") : (lang === "en" ? "Copy code" : "نسخ الكود")}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? (lang === "en" ? "Copied" : "تم النسخ") : (lang === "en" ? "Copy" : "نسخ")}</span>
        </button>
      </div>
      <pre dir="ltr" data-lang={language || undefined}><code>{code}</code></pre>
    </div>
  );
}

/**
 * Minimal, XSS-safe Markdown renderer supporting headings, lists, blockquotes,
 * fenced code blocks, inline formatting, and tables.
 */
export default function Markdown({ text, lang = "ar" }) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let list = null;
  let quoteLines = [];
  let tableRows = [];
  let inCode = false;
  let codeLang = "";
  let codeLines = [];

  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={`list-${blocks.length}`}>
        {list.items.map((item, j) => (
          <li key={j}>{renderInline(item)}</li>
        ))}
      </Tag>
    );
    list = null;
  };

  const flushQuote = () => {
    if (!quoteLines.length) return;
    blocks.push(
      <blockquote key={`quote-${blocks.length}`}>
        {quoteLines.map((q, j) => (
          <p key={j}>{renderInline(q)}</p>
        ))}
      </blockquote>
    );
    quoteLines = [];
  };

  const flushTable = () => {
    if (!tableRows.length) return;
    const filtered = tableRows.filter((row) => !isSeparatorRow(row));
    if (!filtered.length) {
      tableRows = [];
      return;
    }
    const [headerRow, ...bodyRows] = filtered;
    const headers = parseTableCells(headerRow);
    blocks.push(
      <div className="md-table-wrap" key={`table-${blocks.length}`}>
        <table>
          <thead>
            <tr>
              {headers.map((cell, idx) => (
                <th key={idx}>{renderInline(cell)}</th>
              ))}
            </tr>
          </thead>
          {bodyRows.length > 0 && (
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {parseTableCells(row).map((cell, cIdx) => (
                    <td key={cIdx}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
    );
    tableRows = [];
  };

  const flushAll = () => {
    flushList();
    flushQuote();
    flushTable();
  };

  lines.forEach((raw, i) => {
    const trimmed = raw.trim();

    if (trimmed.startsWith("```")) {
      if (!inCode) {
        flushAll();
        inCode = true;
        codeLang = trimmed.slice(3).trim();
        codeLines = [];
      } else {
        blocks.push(
          <CodeBlock key={`code-${i}`} code={codeLines.join("\n")} language={codeLang} lang={lang} />
        );
        inCode = false;
        codeLang = "";
        codeLines = [];
      }
      return;
    }

    if (inCode) {
      codeLines.push(raw);
      return;
    }

    if (!trimmed || /^[-*_]{3,}$/.test(trimmed)) {
      flushAll();
      return;
    }

    if (isTableRow(trimmed)) {
      flushList();
      flushQuote();
      tableRows.push(trimmed);
      return;
    }
    flushTable();

    if (trimmed.startsWith(">")) {
      flushList();
      quoteLines.push(trimmed.replace(/^>\s?/, ""));
      return;
    }
    flushQuote();

    let m;
    if ((m = trimmed.match(/^#{1,6}\s+(.*)$/))) {
      flushList();
      blocks.push(<h4 key={`h-${i}`}>{renderInline(m[1])}</h4>);
      return;
    }

    if ((m = trimmed.match(/^[-*\u2022]\s+(.*)$/))) {
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(m[1]);
      return;
    }

    if ((m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(m[1]);
      return;
    }

    flushList();
    blocks.push(<p key={`p-${i}`}>{renderInline(trimmed)}</p>);
  });

  if (inCode && codeLines.length) {
    blocks.push(
      <CodeBlock key="code-unclosed" code={codeLines.join("\n")} language={codeLang} lang={lang} />
    );
  }

  flushAll();

  return <div className="md">{blocks}</div>;
}
