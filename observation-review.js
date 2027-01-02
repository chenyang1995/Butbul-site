(() => {
  const esc = (value) => String(value ?? "").replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  let data = null;
  let ready = false;

  function day(market, date) {
    if (!data || !date) return null;
    const rows = (data.rows || []).filter((row) => row.market === market && row.date === date);
    const excluded = (data.excluded || []).filter((row) => row.market === market);
    if (!rows.length) return null;
    return { market, date, rows, excluded, label: data.label, freeze: data.freeze, note: data.note, model: data.model };
  }

  function counts(block) {
    const total = block.rows.length;
    const hit = (key) => block.rows.filter((row) => row[key]).length;
    return [
      ["胜平负单选", hit("wdl_single_hit"), total],
      ["胜平负双选", hit("wdl_double_hit"), total],
      ["让球单选", hit("handicap_single_hit"), total],
      ["让球双选", hit("handicap_double_hit"), total],
      ["总球单档", hit("goal1_hit"), total],
      ["总球双档", hit("goal2_hit"), total],
      ["总球三档", hit("goal3_hit"), total],
      ["比分首选", hit("score1_hit"), total],
      ["比分前三", hit("score3_hit"), total],
    ];
  }

  function summaryLabel(block) {
    const row = counts(block)[0];
    return `观察复盘 ${row[1]}/${row[2]} 单向 · 非正式结算`;
  }

  function lineText(value) {
    const line = Number(value);
    if (!Number.isFinite(line)) return "让球线未知";
    return "让球 " + (line > 0 ? "+" : "") + line;
  }

  function fields(row) {
    return [
      ["胜平负单选", row.wdl_single, row.wdl_single_hit],
      ["胜平负双选", (row.wdl_double || []).join(" / "), row.wdl_double_hit],
      [lineText(row.line) + " 单选", row.handicap_single, row.handicap_single_hit],
      ["让球双选", (row.handicap_double || []).join(" / "), row.handicap_double_hit],
      ["总球单档", (row.goals_triple || [])[0] || "", row.goal1_hit],
      ["总球双档", (row.goals_double || []).join("/"), row.goal2_hit],
      ["总球三档", (row.goals_triple || []).join("/"), row.goal3_hit],
      ["比分首选", row.score_top, row.score1_hit],
      ["比分前三", (row.score_top3 || []).join(" / "), row.score3_hit],
    ];
  }

  function auditHtml(block) {
    const summary = counts(block).map(([label, hits, total]) => `<span>${esc(label)}<b>${hits}/${total}</b></span>`).join("");
    const rows = block.rows.map((row) => {
      const no = block.market === "BD" ? String(row.no).padStart(3, "0") : row.no;
      const body = fields(row).map(([label, value, hit]) => `<div class="audit-field"><span>${esc(label)}</span><b>${esc(value || "未记录")}</b><span class="${hit ? "correct" : ""}">${hit ? "✓ 中" : "× 未中"}</span></div>`).join("");
      return `<details class="audit"><summary><span class="audit-meta">${esc(no)} · 观察复盘</span><span class="audit-match"><strong>${esc(row.home)}</strong><em>${esc(row.score)}</em><strong>${esc(row.away)}</strong></span><span class="audit-meta">非正式结算</span></summary><div class="audit-body">${body}</div></details>`;
    }).join("");
    const excluded = (block.excluded || []).map((row) => `<p>${esc(row.no)} ${esc(row.name)} · ${esc(row.reason)} · 不计命中分母</p>`).join("");
    return `<p class="source-caveat">${esc(block.label)} · ${esc(block.model || "V5")} · 冻结 ${esc(block.freeze)} · ${esc(block.note)} 不并入正式结算样本，也不写入模拟资金。</p><div class="audit-counts">${summary}</div>${rows}${excluded ? `<div class="source-caveat">${excluded}</div>` : ""}`;
  }

  function poster(block) {
    const stats = counts(block);
    const width = 1080;
    let y = 250;
    const parts = [];
    const text = (x, yy, value, size, color, anchor) => {
      parts.push(`<text x="${x}" y="${yy}" font-size="${size}" fill="${color}" font-weight="650" text-anchor="${anchor || "start"}">${esc(value)}</text>`);
    };
    text(48, 78, "观察复盘", 54, "#f4f7fb");
    text(1032, 78, block.date + "  ·  非正式结算", 28, "#d7e2c8", "end");
    text(48, 132, "冻结 " + block.freeze + "  ·  V5赛前选项 × 已核比分", 26, "#b7c3b0");
    text(48, 188, "不写正式账本，缺预测不计分母", 24, "#8ea084");
    stats.forEach(([label, hits, total], index) => {
      const x = 70 + (index % 3) * 340;
      const yy = 250 + Math.floor(index / 3) * 78;
      text(x, yy, label, 24, "#b7c3b0");
      text(x, yy + 36, hits + "/" + total, 34, "#d6ff4a");
    });
    y = 250 + Math.ceil(stats.length / 3) * 78 + 36;
    block.rows.forEach((row) => {
      const no = block.market === "BD" ? String(row.no).padStart(3, "0") : row.no;
      parts.push(`<rect x="36" y="${y}" width="1008" height="168" rx="18" fill="#121a14"/>`);
      text(58, y + 42, no + "  " + row.home + "  " + row.score + "  " + row.away, 30, "#f4f7fb");
      const brief = [
        "方向 " + row.wdl_single + (row.wdl_single_hit ? " 中" : " 错") + " / " + row.wdl_double.join("/") + (row.wdl_double_hit ? " 中" : " 错"),
        lineText(row.line) + " " + row.handicap_single + (row.handicap_single_hit ? " 中" : " 错"),
        "总球 " + row.goals_double.join("/") + (row.goal2_hit ? " 中" : " 错") + " · 比分 " + row.score_top + (row.score1_hit ? " 中" : " 错"),
      ];
      brief.forEach((line, index) => text(58, y + 84 + index * 28, line, 22, "#d7e2c8"));
      y += 184;
    });
    if (block.excluded?.length) {
      text(48, y + 28, "未计入：" + block.excluded.map((row) => row.no + " " + row.reason).join("；"), 22, "#8ea084");
      y += 64;
    }
    text(48, y + 20, "观察复盘 / 非正式结算", 22, "#d6ff4a");
    const height = y + 64;
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, Microsoft YaHei, sans-serif"><rect width="${width}" height="${height}" fill="#07110c"/>${parts.join("")}</svg>`;
    return { source, height, theme: "observation" };
  }

  async function load() {
    if (ready) return data;
    try {
      const response = await fetch("data/observation_review.json", { cache: "no-store" });
      data = response.ok ? await response.json() : null;
      if (data?.schema !== "observation-review-v1" || data.label !== "观察复盘/非正式结算") data = null;
    } catch {
      data = null;
    }
    ready = true;
    window.dispatchEvent(new Event("observation-review-ready"));
    if (typeof renderResults === "function") renderResults();
    return data;
  }

  window.ObservationReview = {
    get ready() { return ready; },
    day,
    summaryLabel,
    auditHtml,
    poster,
    load,
  };
  load();
})();
