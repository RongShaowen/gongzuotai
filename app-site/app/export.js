import { FIELD_ORDER } from "./fields.js";

function csvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function sourceBits(item) {
  if (!item?.source) return { page: "", section: "", quote: "" };
  return {
    page: item.source.page ?? "",
    section: item.source.section || item.source.table || "",
    quote: item.source.quote || "",
  };
}

export function toCsv(files, { includeSources = true, includeOmissions = true } = {}) {
  const header = ["document", "file", "field", "status", "value", "page", "section", "quote"];
  const rows = [header];
  for (const file of files) {
    if (!file.result?.comparable) continue;
    for (const field of FIELD_ORDER) {
      const cell = file.result.fields[field.key];
      if (!cell.items.length) {
        rows.push([
          file.docCode,
          file.name,
          field.label,
          cell.status,
          cell.reason || "",
          "",
          "",
          "",
        ]);
        continue;
      }
      for (const item of cell.items) {
        const source = includeSources ? sourceBits(item) : { page: "", section: "", quote: "" };
        rows.push([
          file.docCode,
          file.name,
          field.label,
          "found",
          item.text,
          source.page,
          source.section,
          includeSources ? source.quote : "",
        ]);
      }
    }
    if (includeOmissions) {
      for (const omission of file.result.omissions) {
        const source = includeSources ? sourceBits({ source: omission.source }) : { page: "", section: "", quote: "" };
        rows.push([
          file.docCode,
          file.name,
          "Omitted or unstated",
          omission.status,
          `${omission.label}: ${omission.detail}`,
          source.page,
          source.section,
          includeSources ? source.quote : "",
        ]);
      }
    }
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

export function toMarkdown(files, { includeSources = true, includeOmissions = true } = {}) {
  const comparable = files.filter((file) => file.result?.comparable);
  const lines = [];
  lines.push("# Materials comparison");
  lines.push("");
  lines.push("Extracted on this computer from PDFs the user added. Values that were not found are marked. Performance numbers use different adsorbates, units, and conditions, so they should not be compared directly.");
  lines.push("");
  lines.push("| Field | " + comparable.map((file) => `${file.docCode} ${file.result.label.sample || file.name}`).join(" | ") + " |");
  lines.push("| --- | " + comparable.map(() => "---").join(" | ") + " |");
  for (const field of FIELD_ORDER) {
    const cells = comparable.map((file) => markdownCell(file.result.fields[field.key], includeSources));
    lines.push(`| ${field.label} | ${cells.join(" | ")} |`);
  }
  if (includeOmissions) {
    const cells = comparable.map((file) => {
      const items = file.result.omissions.filter((item) => item.status !== "stated");
      if (!items.length) return "None recorded";
      return items.map((item, index) => `${index + 1}. ${item.label}: ${item.detail}`).join("<br>");
    });
    lines.push(`| Omitted or unstated steps | ${cells.join(" | ")} |`);
  }
  lines.push("");
  lines.push("Patent text, if a text-layer patent is included, is technical extraction only and is not legal advice.");
  lines.push("");
  return lines.join("\n");
}

function markdownCell(cell, includeSources) {
  if (!cell.items.length) {
    const label = cell.status === "not_found" ? "Not found" : "Not stated";
    return `${label}${cell.reason ? ". " + cell.reason : ""}`;
  }
  return cell.items
    .map((item) => {
      const page = item.source?.page ? ` (p. ${item.source.page})` : "";
      return includeSources ? `${item.text}${page}` : item.text;
    })
    .join("<br>");
}

export function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
