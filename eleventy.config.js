import fs from "node:fs";
import { createHash } from "node:crypto";

// Eleventy turns the editable content in src/ into the website in _site/.
export default function (eleventyConfig) {
  // Files copied to the site as they are
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/js");
  eleventyConfig.addPassthroughCopy("src/fonts");
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy("src/downloads");
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });
  eleventyConfig.addPassthroughCopy({ "src/_headers": "_headers" }); // Cloudflare Pages security headers

  // Turn plain text with blank lines into paragraphs
  eleventyConfig.addFilter("paras", (text = "") =>
    String(text)
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
      .join("\n")
  );

  eleventyConfig.addFilter("niceDate", (value) =>
    value ? new Date(value).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ""
  );
  // Every review on the site, once each: homepage first, then service and area pages
  eleventyConfig.addFilter("allReviews", (homeItems = [], ...pageLists) => {
    const seen = new Set();
    const pages = pageLists.flat().map((p) => p.data?.reviews?.items || []);
    return [homeItems, ...pages].flat().filter((r) => {
      const key = r.name; // the same client can appear on several pages with a shorter quote
      if (!r.quote || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

  eleventyConfig.addFilter("year", () => new Date().getFullYear());
  eleventyConfig.addFilter("isoDate", (value) => (value ? new Date(value).toISOString().slice(0, 10) : ""));

  // Responsive photos. Each photo is made into several smaller WebP copies when the site is built
  // (in _site/img), so phones download a small one and big screens a sharp one. New photos added in
  // the editor are included automatically. The original stays as the fallback for old browsers.
  const photos = new Map(); // "/images/x.jpg" -> { file, width, height, hash }
  const jobs = new Map(); // copies to make: output path -> settings
  const widths = [360, 540, 720, 960, 1280, 1600];
  let sharp = null;

  eleventyConfig.on("eleventy.before", async () => {
    try {
      sharp = (await import("sharp")).default;
    } catch (e) {
      console.warn("[photos] sharp isn't available, so the original photos are used:", e.message);
      return;
    }
    const files = fs.readdirSync("src/images", { recursive: true }).map((f) => String(f).replace(/\\/g, "/"));
    await Promise.all(
      files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).map(async (f) => {
        const file = `src/images/${f}`;
        const { width, height, orientation } = await sharp(file).metadata();
        const turned = orientation >= 5; // photos saved sideways by a phone
        photos.set(`/images/${f}`, { file, width: turned ? height : width, height: turned ? width : height, hash: hashFile(file) });
      })
    );
  });

  // The smaller copies of one photo. With a ratio (e.g. "4/5") the copies are cropped to that shape,
  // so a wide photo in a tall box doesn't send the parts nobody sees.
  const copies = (src, ratio) => {
    const p = photos.get(src);
    if (!p) return null;
    let w = p.width, h = p.height;
    if (ratio) {
      const [a, b] = ratio.split("/").map(Number);
      if (w / h <= a / b) return copies(src); // already that narrow: the box trims top and bottom
      w = Math.round((h * a) / b);
    }
    const name = src.split("/").pop().replace(/\.\w+$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    const list = [...widths.filter((x) => x < w * 0.92), w];
    const srcset = list.map((x) => {
      const out = `/img/${name}-${x}${ratio ? "-" + ratio.replace("/", "x") : ""}.${p.hash}.webp`;
      jobs.set(out, { file: p.file, crop: ratio ? { w, h } : null, width: x });
      return `${out} ${x}w`;
    });
    return { srcset: srcset.join(", "), width: w, height: h };
  };

  // {% image photo, "description", "sizes", "class", lazy, "4/5 on phones", "3/4 everywhere", "50vw: its width on phones" %}
  eleventyConfig.addShortcode("image", (src, alt = "", sizes = "100vw", cls = "", lazy = true, phoneRatio = "", ratio = "", phoneSizes = "100vw") => {
    if (!src) return "";
    const attrs = [
      cls && `class="${cls}"`,
      `alt="${escapeHtml(String(alt || ""))}"`,
      lazy ? `loading="lazy" decoding="async"` : `fetchpriority="high"`,
    ].filter(Boolean).join(" ");
    const main = copies(src, ratio);
    if (!main) return `<img src="${escapeHtml(src)}" ${attrs}>`;
    const phone = phoneRatio && copies(src, phoneRatio);
    return (
      `<picture>` +
      (phone ? `<source media="(max-width: 860px)" type="image/webp" srcset="${phone.srcset}" sizes="${phoneSizes}">` : "") +
      `<source type="image/webp" srcset="${main.srcset}" sizes="${sizes}">` +
      `<img src="${escapeHtml(src)}" width="${main.width}" height="${main.height}" ${attrs}></picture>`
    );
  });

  eleventyConfig.on("eleventy.after", async ({ dir }) => {
    if (!sharp || !jobs.size) return;
    const cache = ".cache/img";
    fs.mkdirSync(cache, { recursive: true });
    fs.mkdirSync(`${dir.output}/img`, { recursive: true });
    await Promise.all(
      [...jobs].map(async ([out, j]) => {
        const kept = `${cache}/${out.split("/").pop()}`;
        if (!fs.existsSync(kept)) {
          let pic = sharp(j.file).rotate();
          if (j.crop) pic = pic.resize(j.crop.w, j.crop.h, { fit: "cover" });
          await sharp(await pic.toBuffer()).resize({ width: j.width }).webp({ quality: 75, effort: 5, smartSubsample: true }).toFile(kept);
        }
        fs.copyFileSync(kept, `${dir.output}${out}`);
      })
    );
    console.log(`[photos] ${jobs.size} lighter copies ready`);
  });

  // Adds a short code to a file's address that changes when the file changes, so browsers can keep
  // the styles and script for a year and still get the new version straight away.
  eleventyConfig.addFilter("fresh", (path) => `${path}?v=${hashFile("src" + path)}`);

  // Articles: give each heading an address, and list them for "In this guide"
  const slug = (t) => t.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  eleventyConfig.addFilter("headingIds", (html = "") => html.replace(/<h2>(.*?)<\/h2>/g, (_, t) => `<h2 id="${slug(t)}">${t}</h2>`));
  eleventyConfig.addFilter("headings", (html = "") => [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => ({ id: slug(m[1]), text: m[1] })));
  // Three more guides: the same subject first, then the newest of the rest
  eleventyConfig.addFilter("moreGuides", (all = [], url, category, picks = []) => {
    const rest = all.filter((p) => p.url !== url);
    const chosen = picks.map((slugName) => rest.find((p) => p.fileSlug === slugName)).filter(Boolean);
    const same = rest.filter((p) => p.data.category === category);
    return [...new Set([...chosen, ...same, ...rest])].slice(0, 3);
  });
  eleventyConfig.addFilter("inCategory", (all = [], category) => all.filter((p) => p.data.category === category));

  // Clean addresses: Cloudflare Pages serves /proposals.html at /proposals (and redirects the .html
  // version there), so links, canonical tags and the sitemap use the address without ".html".
  // The files themselves keep their .html names.
  eleventyConfig.addTransform("cleanUrls", function (content) {
    const out = this.page.outputPath || "";
    if (!/\.(html|xml)$/.test(out)) return content;
    return content.replace(
      /(["'>])((?:https:\/\/allurecoevents\.co\.uk)?\/[A-Za-z0-9\/_-]*?)(index)?\.html(?=[#?"'<])/g,
      "$1$2" // "/index.html" becomes "/", "/proposals.html" becomes "/proposals"
    );
  });

  const byOrder = (a, b) => (a.data.order ?? 99) - (b.data.order ?? 99);
  eleventyConfig.addCollection("servicePages", (api) => api.getFilteredByGlob("src/services/*.md").sort(byOrder));
  eleventyConfig.addCollection("seasonalPages", (api) => api.getFilteredByGlob("src/seasonal/*.md").sort(byOrder));
  eleventyConfig.addCollection("areaPages", (api) => api.getFilteredByGlob("src/areas/*.md").sort(byOrder));
  eleventyConfig.addCollection("articles", (api) =>
    api.getFilteredByGlob("src/journal/*.md").sort((a, b) => b.date - a.date)
  );
  eleventyConfig.addCollection("caseStudies", (api) =>
    api.getFilteredByGlob("src/portfolio/*.md").filter((p) => p.data.published).sort((a, b) => b.date - a.date)
  );

  return {
    dir: { input: "src", includes: "_includes", data: "_data", output: "_site" },
    markdownTemplateEngine: false,
    htmlTemplateEngine: "njk",
  };
}

function hashFile(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
