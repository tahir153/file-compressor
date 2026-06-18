/* Squish — client-side image & PDF compressor.
   No uploads: everything runs locally in the browser. */

const { PDFDocument } = PDFLib;
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const results = document.getElementById("results");
const controls = document.getElementById("controls");
const clearBtn = document.getElementById("clearBtn");
const quality = document.getElementById("quality");
const qualityOut = document.getElementById("qualityOut");
const totalSavedEl = document.getElementById("totalSaved");

let totalSaved = 0;

/* ---------- helpers ---------- */
const fmtBytes = (b) => {
  if (b < 1024) return b + " B";
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
  return (b / (1024 * 1024)).toFixed(2) + " MB";
};

const qualityLabel = (q) =>
  q <= 0.45 ? "Smallest" : q <= 0.65 ? "Smaller" : q <= 0.8 ? "Balanced" : "High quality";

quality.addEventListener("input", () => {
  qualityOut.textContent = qualityLabel(parseFloat(quality.value));
});
qualityOut.textContent = qualityLabel(parseFloat(quality.value));

/* ---------- drag & drop wiring ---------- */
dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
});
fileInput.addEventListener("change", () => handleFiles(fileInput.files));

["dragenter", "dragover"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("drag"); })
);
["dragleave", "drop"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("drag"); })
);
dropzone.addEventListener("drop", (e) => handleFiles(e.dataTransfer.files));

clearBtn.addEventListener("click", () => {
  results.innerHTML = "";
});

/* ---------- main entry ---------- */
function handleFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  files.forEach(processFile);
  fileInput.value = "";
}

function processFile(file) {
  const card = buildCard(file);
  results.prepend(card.el);

  const q = parseFloat(quality.value);
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const isImg = file.type.startsWith("image/");

  const run = isPdf ? compressPdf(file, q) : isImg ? compressImage(file, q) : null;

  if (!run) {
    card.fail("Unsupported file type");
    return;
  }

  run
    .then(({ blob, name }) => card.done(blob, name))
    .catch((err) => {
      console.error(err);
      card.fail("Could not compress this file");
    });
}

/* ---------- image compression (canvas re-encode) ---------- */
function compressImage(file, q) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement("canvas");
      // Optionally downscale very large images for stronger savings.
      const MAX = 2400;
      let { width, height } = img;
      if (Math.max(width, height) > MAX) {
        const s = MAX / Math.max(width, height);
        width = Math.round(width * s);
        height = Math.round(height * s);
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      const hasAlpha = imageHasAlpha(ctx, width, height);
      // Opaque -> JPEG (best ratio). Transparent -> WebP, fall back to PNG.
      const type = hasAlpha ? "image/webp" : "image/jpeg";
      const ext = hasAlpha ? "webp" : "jpg";

      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error("encode failed"));
          resolve({ blob, name: renameWithExt(file.name, ext) });
        },
        type,
        q
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode failed")); };
    img.src = url;
  });
}

function imageHasAlpha(ctx, w, h) {
  // Sample to avoid scanning every pixel on huge images.
  const step = Math.max(1, Math.floor((w * h) / 100000));
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4 * step) {
    if (data[i] < 250) return true;
  }
  return false;
}

/* ---------- pdf compression (rasterize + re-embed as JPEG) ---------- */
async function compressPdf(file, q) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const out = await PDFDocument.create();

  // Lower DPI scale for stronger compression at smaller strengths.
  const scale = 1.1 + q * 0.9; // ~1.4 (small) → ~2.0 (high quality)

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    const jpegData = await new Promise((res) =>
      canvas.toBlob((b) => res(b.arrayBuffer()), "image/jpeg", q)
    ).then((b) => b);

    const jpeg = await out.embedJpg(jpegData);
    const pageDims = page.getViewport({ scale: 1 });
    const p = out.addPage([pageDims.width, pageDims.height]);
    p.drawImage(jpeg, { x: 0, y: 0, width: pageDims.width, height: pageDims.height });
  }

  const bytes = await out.save();
  const blob = new Blob([bytes], { type: "application/pdf" });
  return { blob, name: renameWithSuffix(file.name, "-compressed") };
}

/* ---------- naming ---------- */
function renameWithExt(name, ext) {
  const base = name.replace(/\.[^.]+$/, "");
  return `${base}-compressed.${ext}`;
}
function renameWithSuffix(name, suffix) {
  const m = name.match(/^(.*?)(\.[^.]+)?$/);
  return `${m[1]}${suffix}${m[2] || ""}`;
}

/* ---------- UI card ---------- */
function buildCard(file) {
  const el = document.createElement("div");
  el.className = "card";

  const isImg = file.type.startsWith("image/");
  const thumbNode = isImg
    ? Object.assign(document.createElement("img"), {
        className: "thumb",
        src: URL.createObjectURL(file),
      })
    : fileGlyph();

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.innerHTML = `
    <div class="fname">${escapeHtml(file.name)}</div>
    <div class="sizes">${fmtBytes(file.size)} · <span class="status"><span class="spinner"></span> compressing…</span></div>
    <div class="bar"><i></i></div>`;

  const actions = document.createElement("div");
  actions.className = "actions";
  const dl = document.createElement("button");
  dl.className = "dl-btn";
  dl.textContent = "Download";
  dl.disabled = true;
  actions.appendChild(dl);

  el.append(thumbNode, meta, actions);

  const statusEl = meta.querySelector(".status");
  const sizesEl = meta.querySelector(".sizes");
  const barEl = meta.querySelector(".bar > i");

  return {
    el,
    done(blob, name) {
      const orig = file.size;
      const next = blob.size;
      const diff = orig - next;
      const pct = orig ? Math.round((diff / orig) * 100) : 0;
      const url = URL.createObjectURL(blob);

      if (diff > 0) {
        sizesEl.innerHTML =
          `${fmtBytes(orig)} → <span class="new">${fmtBytes(next)}</span> ` +
          `<span class="save">(−${pct}%)</span>`;
        barEl.style.width = Math.min(100, pct) + "%";
        totalSaved += diff;
        totalSavedEl.textContent = fmtBytes(totalSaved);
      } else {
        // Already optimal — keep the original file instead of a bigger one.
        sizesEl.innerHTML =
          `${fmtBytes(orig)} · <span class="grow">already optimized, original kept</span>`;
        barEl.style.width = "100%";
      }

      const finalBlob = diff > 0 ? blob : file;
      const finalName = diff > 0 ? name : file.name;
      const finalUrl = diff > 0 ? url : URL.createObjectURL(file);

      dl.disabled = false;
      dl.addEventListener("click", () => {
        const a = document.createElement("a");
        a.href = finalUrl;
        a.download = finalName;
        a.click();
      });
    },
    fail(msg) {
      sizesEl.innerHTML = `<span class="status err">${escapeHtml(msg)}</span>`;
      barEl.parentElement.remove();
    },
  };
}

function fileGlyph() {
  const d = document.createElement("div");
  d.className = "thumb";
  d.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/></svg>`;
  return d;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
